import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  applyPatch,
  exportRust,
  health,
  proposePatch,
  runProject,
  validateProject,
  type GraphPatch,
} from './api/client'
import { GraphCanvas } from './components/GraphCanvas'
import { Inspector } from './components/Inspector'
import { LibraryPanel } from './components/LibraryPanel'
import pilotFixture from './fixtures/pilot-json-pipeline.wvx.json'
import { edgeErrorPaths, localBindingDiagnostics } from './model/diagnostics'
import {
  addInstanceFromCapability,
  autoLayout,
  connect,
  disconnect,
  ensurePositions,
  layoutFallback,
  removeInstance,
  selectImplementation,
  setInstancePosition,
  updateInstanceConfig,
} from './model/project'
import {
  clearSavedProject,
  downloadProjectFile,
  loadMeta,
  loadProject,
  readProjectFile,
  saveProject,
  type SaveMeta,
} from './model/storage'
import type {
  Capability,
  Diagnostic,
  PortPath,
  Project,
  RunResult,
  Selection,
  ValidationReport,
} from './types'

type StudioMode = 'design' | 'run' | 'code'

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function initialProject(): { project: Project; fromSave: boolean } {
  try {
    const saved = loadProject()
    // Ignore empty/corrupt saves so the canvas is never blank on first paint.
    if (saved && Array.isArray(saved.instances) && saved.instances.length > 0) {
      return { project: ensurePositions(saved), fromSave: true }
    }
  } catch {
    // fall through to pilot
  }
  return { project: ensurePositions(pilotFixture as Project), fromSave: false }
}

export default function App() {
  const boot = useMemo(() => initialProject(), [])
  const [project, setProject] = useState<Project>(() => boot.project)
  const [selection, setSelection] = useState<Selection>(null)
  const [connectFrom, setConnectFrom] = useState<PortPath | null>(null)
  const [serverOk, setServerOk] = useState<boolean | null>(null)
  const [status, setStatus] = useState(() =>
    boot.fromSave ? `Restored local save (${loadMeta()?.savedAt ?? '…'})` : 'Ready',
  )
  const [validation, setValidation] = useState<ValidationReport | null>(null)
  const [runResult, setRunResult] = useState<RunResult | null>(null)
  const [inputJson, setInputJson] = useState('{"hello":"world"}')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<StudioMode>('design')
  const [codeText, setCodeText] = useState('')
  const [pendingPatch, setPendingPatch] = useState<GraphPatch | null>(null)
  const [saveMeta, setSaveMeta] = useState<SaveMeta | null>(() => loadMeta())
  const [dirty, setDirty] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Track edits for dirty flag
  const setProjectTracked = useCallback((update: Project | ((p: Project) => Project)) => {
    setProject(prev => {
      const next = typeof update === 'function' ? update(prev) : update
      setDirty(true)
      return next
    })
  }, [])

  // Autosave (debounced) — positions, bindings, impls, config
  useEffect(() => {
    if (!dirty) return
    const t = window.setTimeout(() => {
      const meta = saveProject(project)
      setSaveMeta(meta)
      setDirty(false)
      setStatus(s => (s.startsWith('Saved') || s === 'Ready' || s.includes('Restored') || s.includes('local')
        ? `Autosaved ${new Date(meta.savedAt).toLocaleTimeString()}`
        : s))
    }, 600)
    return () => window.clearTimeout(t)
  }, [project, dirty])

  useEffect(() => {
    let alive = true
    const tick = async () => {
      const ok = await health()
      if (alive) setServerOk(ok)
    }
    void tick()
    const id = window.setInterval(tick, 4000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConnectFrom(null)
        setPendingPatch(null)
        setStatus('Cancelled')
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection?.type === 'binding') {
        const [fi, fp] = selection.from.split('.')
        const [ti, tp] = selection.to.split('.')
        if (fi && fp && ti && tp) {
          setProjectTracked(p => disconnect(p, { instance: fi, port: fp }, { instance: ti, port: tp }))
          setSelection(null)
          setStatus('Binding removed')
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection?.type === 'instance') {
        const tag = (e.target as HTMLElement)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
        setProjectTracked(p => removeInstance(p, selection.id))
        setSelection(null)
        setStatus('Instance removed')
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        const meta = saveProject(project)
        setSaveMeta(meta)
        setDirty(false)
        setStatus(`Saved ${new Date(meta.savedAt).toLocaleTimeString()}`)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection, project, setProjectTracked])

  const localDiags = useMemo(() => localBindingDiagnostics(project), [project])
  const edgeErrors = useMemo(() => {
    const fromServer = validation?.diagnostics ?? []
    return edgeErrorPaths([...localDiags, ...fromServer])
  }, [localDiags, validation])

  const allDiagnostics: Diagnostic[] = useMemo(() => {
    const map = new Map<string, Diagnostic>()
    for (const d of localDiags) map.set(`${d.code}:${d.path}:${d.message}`, d)
    for (const d of validation?.diagnostics ?? []) map.set(`${d.code}:${d.path}:${d.message}`, d)
    return [...map.values()]
  }, [localDiags, validation])

  const runHighlight = useMemo(() => {
    const set = new Set<string>()
    for (const t of runResult?.traces ?? []) {
      if (!t.error) set.add(t.instance_id)
    }
    return set
  }, [runResult])

  const onPortClick = useCallback((path: PortPath, isOutput: boolean) => {
    if (isOutput) {
      setConnectFrom(path)
      setStatus(`Connect from ${path.instance}.${path.port} — click an input port`)
      return
    }
    if (!connectFrom) {
      setStatus('Select an output port first (green), then an input port')
      return
    }
    setProjectTracked(p => connect(p, connectFrom, path))
    setConnectFrom(null)
    setStatus(`Bound ${connectFrom.instance}.${connectFrom.port} → ${path.instance}.${path.port}`)
  }, [connectFrom, setProjectTracked])

  const onAddCapability = (cap: Capability) => {
    setProjectTracked(p => {
      const n = p.instances.length
      const { project: next, instance } = addInstanceFromCapability(p, cap, layoutFallback(n))
      setSelection({ type: 'instance', id: instance.id })
      setStatus(`Added ${instance.id}`)
      return next
    })
  }

  const doSave = () => {
    const meta = saveProject(project)
    setSaveMeta(meta)
    setDirty(false)
    setStatus(`Saved ${new Date(meta.savedAt).toLocaleTimeString()}`)
  }

  const doLoadPilot = () => {
    if (dirty && !window.confirm('Discard unsaved changes and load pilot fixture?')) return
    setProject(ensurePositions(pilotFixture as Project))
    setDirty(true)
    setRunResult(null)
    setValidation(null)
    setCodeText('')
    setPendingPatch(null)
    setStatus('Loaded pilot fixture')
  }

  const doClearSave = () => {
    clearSavedProject()
    setSaveMeta(null)
    setStatus('Local save cleared')
  }

  const onImportFile = async (file: File) => {
    try {
      const p = await readProjectFile(file)
      setProject(p)
      setDirty(true)
      setRunResult(null)
      setValidation(null)
      setStatus(`Imported ${file.name}`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Import failed')
    }
  }

  const doValidate = async () => {
    setBusy(true)
    try {
      const res = await validateProject(project)
      setValidation(res.data ?? { diagnostics: [] })
      setStatus(res.ok ? 'Valid ✓' : `Invalid: ${res.diagnostics?.join('; ') || 'see diagnostics'}`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Validate failed')
    } finally {
      setBusy(false)
    }
  }

  const doRun = async () => {
    setBusy(true)
    setMode('run')
    try {
      const res = await runProject(project, inputJson)
      setRunResult(res.data ?? null)
      setStatus(res.ok ? 'Run ok' : `Run failed: ${res.diagnostics?.join('; ')}`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Run failed')
      setRunResult(null)
    } finally {
      setBusy(false)
    }
  }

  const doExport = async () => {
    setBusy(true)
    try {
      const res = await exportRust(project)
      if (!res.data) throw new Error(res.diagnostics?.join('; ') || 'export failed')
      const pipeline = res.data.files.find(f => f.relative_path.endsWith('generated_pipeline.rs'))
      const parts = res.data.files.map(f => `// === ${f.relative_path} ===\n${f.contents}`)
      setCodeText(pipeline?.contents ?? parts.join('\n\n'))
      setMode('code')
      downloadText(`${res.data.package_name}-export.txt`, parts.join('\n\n'))
      setStatus(`Exported ${res.data.files.length} files · Code mode open`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  const doProposePatch = async () => {
    setBusy(true)
    try {
      const res = await proposePatch()
      if (!res.data) throw new Error(res.diagnostics?.join('; ') || 'propose failed')
      setPendingPatch(res.data)
      setStatus(`GraphPatch proposed (${res.data.ops.length} ops) — Accept or Reject`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Propose failed')
    } finally {
      setBusy(false)
    }
  }

  const doAcceptPatch = async () => {
    if (!pendingPatch) return
    setBusy(true)
    try {
      // Apply onto empty base if user wants full pilot, else current project
      const base = project.instances.length === 0
        ? { ...project, instances: [], bindings: [], capabilities: [] }
        : project
      const res = await applyPatch(base, pendingPatch)
      if (!res.data) throw new Error(res.diagnostics?.join('; ') || 'apply failed')
      setProjectTracked(ensurePositions(res.data.project))
      setValidation(res.data.validation)
      setPendingPatch(null)
      setStatus(res.ok ? `Applied ${res.data.applied_ops} patch ops` : 'Patch applied with validation errors')
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Apply failed')
    } finally {
      setBusy(false)
    }
  }

  const outputPreview = useMemo(() => {
    if (!runResult?.outputs) return ''
    const bytes = runResult.outputs['serialize.bytes'] ?? runResult.outputs['output.bytes']
    if (Array.isArray(bytes)) {
      try {
        return new TextDecoder().decode(Uint8Array.from(bytes as number[]))
      } catch {
        return JSON.stringify(bytes)
      }
    }
    if (bytes && typeof bytes === 'object' && 'Bytes' in (bytes as object)) {
      const arr = (bytes as { Bytes: number[] }).Bytes
      return new TextDecoder().decode(Uint8Array.from(arr))
    }
    return JSON.stringify(runResult.outputs, null, 2)
  }, [runResult])

  return (
    <div className="app">
      <header className="header">
        <div className="brand">LX</div>
        <div className="brand-text">
          <strong>Loom Studio</strong>
          <span>{project.name}</span>
        </div>
        <span className={`chip ${serverOk ? 'ok' : serverOk === false ? 'bad' : 'warn'}`}>
          {serverOk === null ? 'server…' : serverOk ? 'loom-server' : 'offline'}
        </span>
        <span className="chip">{project.instances.length} nodes</span>
        <span className={`chip${dirty ? ' warn' : ' ok'}`}>{dirty ? 'unsaved' : 'saved'}</span>
        {allDiagnostics.some(d => d.severity === 'error') && (
          <span className="chip bad">{allDiagnostics.filter(d => d.severity === 'error').length} errors</span>
        )}
        <div className="spacer" />
        <span className="muted" style={{ fontSize: 12 }}>
          {status}
          {saveMeta && !dirty ? ` · ${new Date(saveMeta.savedAt).toLocaleTimeString()}` : ''}
        </span>
      </header>

      {serverOk === false && (
        <div className="offline-banner" role="alert">
          <strong>loom-server unreachable</strong>
          <span>
            Start API:
            {' '}
            <code>cd weavatrix-loom ; cargo run -p loom-server</code>
          </span>
        </div>
      )}

      {pendingPatch && (
        <div className="ghost-banner" role="status">
          <strong>GraphPatch proposal</strong>
          <span>{pendingPatch.rationale || `${pendingPatch.ops.length} operations`}</span>
          {pendingPatch.unresolved?.length ? (
            <span className="muted">unresolved: {pendingPatch.unresolved.join('; ')}</span>
          ) : null}
          <button type="button" className="btn primary" disabled={busy} onClick={() => void doAcceptPatch()}>
            Accept
          </button>
          <button type="button" className="btn" onClick={() => { setPendingPatch(null); setStatus('Patch rejected') }}>
            Reject
          </button>
        </div>
      )}

      <div className="toolbar">
        <div className="mode-tabs">
          <button type="button" className={`tool${mode === 'design' ? ' active' : ''}`} onClick={() => setMode('design')}>Design</button>
          <button type="button" className={`tool${mode === 'run' ? ' active' : ''}`} onClick={() => setMode('run')}>Run</button>
          <button type="button" className={`tool${mode === 'code' ? ' active' : ''}`} onClick={() => setMode('code')}>Code</button>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={doLoadPilot}>
          Load pilot
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={doSave} title="Ctrl+S">
          Save
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => downloadProjectFile(project)}>
          Download .wvx.json
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => fileInputRef.current?.click()}>
          Open…
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.wvx.json,application/json"
          style={{ display: 'none' }}
          onChange={e => {
            const f = e.target.files?.[0]
            if (f) void onImportFile(f)
            e.target.value = ''
          }}
        />
        <button type="button" className="btn" disabled={busy} onClick={doClearSave}>
          Clear local
        </button>
        <button type="button" className="btn" disabled={busy || !serverOk} onClick={() => void doValidate()}>
          Validate
        </button>
        <button type="button" className="btn primary" disabled={busy || !serverOk} onClick={() => void doRun()}>
          Run
        </button>
        <button type="button" className="btn" disabled={busy || !serverOk} onClick={() => void doExport()}>
          Export Rust
        </button>
        <button type="button" className="btn" disabled={busy || !serverOk} onClick={() => void doProposePatch()}>
          Propose patch
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setProjectTracked(p => autoLayout(p))
            setStatus('Auto-layout applied')
          }}
        >
          Auto-layout
        </button>
        {connectFrom && (
          <button type="button" className="tool active" onClick={() => { setConnectFrom(null); setStatus('Connect cancelled') }}>
            Connecting {connectFrom.instance}.{connectFrom.port} ×
          </button>
        )}
        <div className="spacer" />
        {mode !== 'code' && (
          <label className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
            input
            <input
              style={{ width: 220, border: '1px solid var(--border)', borderRadius: 8, padding: '5px 8px', background: 'var(--surface-raised)' }}
              value={inputJson}
              onChange={e => setInputJson(e.target.value)}
            />
          </label>
        )}
      </div>

      {mode === 'code' ? (
        <div className="code-panel">
          <div className="code-toolbar">
            <span className="muted">Generated Rust (from export). Mapping: WVX node → adapter → call.</span>
            <button type="button" className="btn" disabled={busy || !serverOk} onClick={() => void doExport()}>
              Refresh export
            </button>
          </div>
          <pre>{codeText || '// Click “Export Rust” or “Refresh export” to load generated_pipeline.rs'}</pre>
        </div>
      ) : (
        <div className="workspace">
          <LibraryPanel onAdd={onAddCapability} serverOk={serverOk} />
          <GraphCanvas
            project={project}
            selection={selection}
            connectFrom={connectFrom}
            runHighlight={runHighlight}
            edgeErrors={edgeErrors}
            onSelect={setSelection}
            onMove={(id, pos) => setProjectTracked(p => setInstancePosition(p, id, pos))}
            onPortClick={onPortClick}
            onDisconnect={(from, to) => {
              setProjectTracked(p => disconnect(p, from, to))
              setSelection(null)
              setStatus('Binding removed')
            }}
          />
          <Inspector
            project={project}
            selection={selection}
            onSelectImplementation={(id, impl) => setProjectTracked(p => selectImplementation(p, id, impl))}
            onUpdateConfig={(id, config) => setProjectTracked(p => updateInstanceConfig(p, id, config))}
            onDeleteInstance={id => {
              setProjectTracked(p => removeInstance(p, id))
              setSelection(null)
            }}
          />
        </div>
      )}

      <div className="bottom">
        <section>
          <h3>{mode === 'run' ? 'Run trace' : 'Diagnostics'}</h3>
          {mode === 'run' && !runResult && <p className="muted">Run the graph to see per-node timings and implementations.</p>}
          {mode === 'run' && runResult?.traces.map(t => (
            <div key={`${t.instance_id}-${t.capability}`} className="trace-row">
              <span className="ms">{t.duration_ms.toFixed(2)} ms</span>
              <span className={t.error ? 'danger' : 'ok'}>{t.error ? 'ERR' : 'ok'}</span>
              <span>{t.instance_id}</span>
              <span className="muted">{t.implementation || t.capability}</span>
            </div>
          ))}
          {allDiagnostics.length === 0 && mode !== 'run' && (
            <p className="ok">No local type errors on bindings.</p>
          )}
          {allDiagnostics.map((d, i) => (
            <p key={i} className={d.severity === 'error' ? 'danger' : 'muted'}>
              [{d.code}] {d.message}
              {d.path ? ` @ ${d.path}` : ''}
            </p>
          ))}
        </section>
        <section>
          <h3>Output</h3>
          <pre className="output-pre">{outputPreview || '—'}</pre>
        </section>
      </div>
    </div>
  )
}
