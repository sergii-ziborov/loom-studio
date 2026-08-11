import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  exportRust,
  health,
  runProject,
  validateProject,
} from './api/client'
import { GraphCanvas } from './components/GraphCanvas'
import { Inspector } from './components/Inspector'
import { LibraryPanel } from './components/LibraryPanel'
import pilotFixture from './fixtures/pilot-json-pipeline.wvx.json'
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
import type {
  Capability,
  PortPath,
  Project,
  RunResult,
  Selection,
  ValidationReport,
} from './types'

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export default function App() {
  const [project, setProject] = useState<Project>(() =>
    ensurePositions(pilotFixture as Project),
  )
  const [selection, setSelection] = useState<Selection>(null)
  const [connectFrom, setConnectFrom] = useState<PortPath | null>(null)
  const [serverOk, setServerOk] = useState<boolean | null>(null)
  const [status, setStatus] = useState('Ready')
  const [validation, setValidation] = useState<ValidationReport | null>(null)
  const [runResult, setRunResult] = useState<RunResult | null>(null)
  const [inputJson, setInputJson] = useState('{"hello":"world"}')
  const [busy, setBusy] = useState(false)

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
        setStatus('Connect cancelled')
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection?.type === 'binding') {
        const [fi, fp] = selection.from.split('.')
        const [ti, tp] = selection.to.split('.')
        if (fi && fp && ti && tp) {
          setProject(p => disconnect(p, { instance: fi, port: fp }, { instance: ti, port: tp }))
          setSelection(null)
          setStatus('Binding removed')
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection?.type === 'instance') {
        const tag = (e.target as HTMLElement)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
        setProject(p => removeInstance(p, selection.id))
        setSelection(null)
        setStatus('Instance removed')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection])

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
    setProject(p => connect(p, connectFrom, path))
    setConnectFrom(null)
    setStatus(`Bound ${connectFrom.instance}.${connectFrom.port} → ${path.instance}.${path.port}`)
  }, [connectFrom])

  const onAddCapability = (cap: Capability) => {
    setProject(p => {
      const n = p.instances.length
      const { project: next, instance } = addInstanceFromCapability(p, cap, layoutFallback(n))
      setSelection({ type: 'instance', id: instance.id })
      setStatus(`Added ${instance.id}`)
      return next
    })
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
      const parts = res.data.files.map(f => `// === ${f.relative_path} ===\n${f.contents}`)
      downloadText(`${res.data.package_name}-export.txt`, parts.join('\n\n'))
      setStatus(`Exported ${res.data.files.length} files`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Export failed')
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
        <div className="spacer" />
        <span className="muted" style={{ fontSize: 12 }}>{status}</span>
      </header>

      {serverOk === false && (
        <div className="offline-banner" role="alert">
          <strong>loom-server unreachable</strong>
          <span>
            Start API in another terminal:
            {' '}
            <code>cd weavatrix-loom ; cargo run -p loom-server</code>
            {' '}
            (default
            {' '}
            <code>http://127.0.0.1:43917</code>
            ). Then refresh — Vite proxies
            {' '}
            <code>/api</code>
            {' '}
            and
            {' '}
            <code>/health</code>
            .
          </span>
        </div>
      )}

      <div className="toolbar">
        <button type="button" className="btn" disabled={busy} onClick={() => {
          setProject(ensurePositions(pilotFixture as Project))
          setRunResult(null)
          setValidation(null)
          setStatus('Loaded pilot fixture')
        }}>
          Load pilot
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
        <button
          type="button"
          className="btn"
          onClick={() => {
            setProject(p => autoLayout(p))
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
        <label className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
          input
          <input
            style={{ width: 220, border: '1px solid var(--border)', borderRadius: 8, padding: '5px 8px', background: 'var(--surface-raised)' }}
            value={inputJson}
            onChange={e => setInputJson(e.target.value)}
          />
        </label>
      </div>

      <div className="workspace">
        <LibraryPanel onAdd={onAddCapability} serverOk={serverOk} />
        <GraphCanvas
          project={project}
          selection={selection}
          connectFrom={connectFrom}
          runHighlight={runHighlight}
          onSelect={setSelection}
          onMove={(id, pos) => setProject(p => setInstancePosition(p, id, pos))}
          onPortClick={onPortClick}
          onDisconnect={(from, to) => {
            setProject(p => disconnect(p, from, to))
            setSelection(null)
            setStatus('Binding removed')
          }}
        />
        <Inspector
          project={project}
          selection={selection}
          onSelectImplementation={(id, impl) => setProject(p => selectImplementation(p, id, impl))}
          onUpdateConfig={(id, config) => setProject(p => updateInstanceConfig(p, id, config))}
          onDeleteInstance={id => {
            setProject(p => removeInstance(p, id))
            setSelection(null)
          }}
        />
      </div>

      <div className="bottom">
        <section>
          <h3>Run trace</h3>
          {!runResult && <p className="muted">Run the graph to see per-node timings and implementations.</p>}
          {runResult?.traces.map(t => (
            <div key={`${t.instance_id}-${t.capability}`} className="trace-row">
              <span className="ms">{t.duration_ms.toFixed(2)} ms</span>
              <span className={t.error ? 'danger' : 'ok'}>{t.error ? 'ERR' : 'ok'}</span>
              <span>{t.instance_id}</span>
              <span className="muted">{t.implementation || t.capability}</span>
            </div>
          ))}
          {validation && validation.diagnostics.length > 0 && (
            <>
              <h3 style={{ marginTop: 12 }}>Diagnostics</h3>
              {validation.diagnostics.map((d, i) => (
                <p key={i} className={d.severity === 'error' ? 'danger' : 'muted'}>
                  [{d.code}] {d.message}
                </p>
              ))}
            </>
          )}
        </section>
        <section>
          <h3>Output</h3>
          <pre className="output-pre">{outputPreview || '—'}</pre>
        </section>
      </div>
    </div>
  )
}
