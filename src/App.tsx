import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import {
  applyPatch,
  exportRust,
  health,
  proposeIntent,
  proposePatch,
  registryAdmission,
  registryTruthful,
  runProject,
  validateProject,
  type GraphPatch,
} from './api/client'
import { AboutModal, STUDIO_CHANNEL, STUDIO_VERSION } from './components/AboutModal'
import { ForgePanel } from './components/ForgePanel'
import { GraphCanvas } from './components/GraphCanvas'
import { Inspector } from './components/Inspector'
import { LibraryPanel } from './components/LibraryPanel'
import pilotFixture from './fixtures/pilot-json-pipeline.wvx.json'
import pilotTextFixture from './fixtures/pilot-text-pipeline.wvx.json'
import pilotHashFixture from './fixtures/pilot-hash-pipeline.wvx.json'
import pilotCompressFixture from './fixtures/pilot-compress-pipeline.wvx.json'
import pilotCodecFixture from './fixtures/pilot-codec-pipeline.wvx.json'
import pilotCodecRoundtripFixture from './fixtures/pilot-codec-roundtrip.wvx.json'
import {
  buildCompareReport,
  extractNodeError,
  extractNodeMs,
  extractRanAs,
  fingerprintOutputs,
  shortImplLabel,
  type ImplCompareReport,
  type ImplCompareRow,
} from './model/compareImpls'
import { edgeErrorPaths, localBindingDiagnostics } from './model/diagnostics'
import {
  insertCapabilityOnEdge,
  midpointPosition,
  type EdgePorts,
} from './model/insertOnEdge'
import {
  addInstanceFromCapability,
  autoLayout,
  connect,
  disconnect,
  ensurePositions,
  findCapability,
  layoutFallback,
  removeInstance,
  selectImplementation,
  setInstancePosition,
  updateInstanceConfig,
} from './model/project'
import { firstCompatibleInput, typeKey } from './model/typesCompat'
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

/** Multi-domain pilots (P2) — mirrors loom-server `/api/v1/pilot/catalog`. */
type PilotId = 'json' | 'text' | 'hash' | 'compress' | 'codec' | 'codec-roundtrip'

const PILOTS: Record<
  PilotId,
  { label: string; family: string; domain: string; fixture: Project; defaultInput: string; notes: string }
> = {
  json: {
    label: 'JSON · D1',
    family: 'data.json',
    domain: '1',
    fixture: pilotFixture as Project,
    defaultInput: '{"hello":"world"}',
    notes: 'parse → path_set → serialize',
  },
  text: {
    label: 'Text',
    family: 'data.text',
    domain: 'text',
    fixture: pilotTextFixture as Project,
    defaultInput: 'Hello Loom',
    notes: 'unicode upper → lower',
  },
  hash: {
    label: 'Hash · D2',
    family: 'data.hash',
    domain: '2',
    fixture: pilotHashFixture as Project,
    defaultInput: 'abc',
    notes: 'SHA-256 multi-impl',
  },
  compress: {
    label: 'Compress · D3',
    family: 'data.compress',
    domain: '3',
    fixture: pilotCompressFixture as Project,
    defaultInput: 'hello loom compress',
    notes: 'gzip → gunzip',
  },
  codec: {
    label: 'Codec · D4',
    family: 'data.codec',
    domain: '4',
    fixture: pilotCodecFixture as Project,
    defaultInput: 'hello',
    notes: 'hex → base64',
  },
  'codec-roundtrip': {
    label: 'Codec RT · D4',
    family: 'data.codec',
    domain: '4',
    fixture: pilotCodecRoundtripFixture as Project,
    defaultInput: 'hello',
    notes: 'hex encode ↔ decode',
  },
}

type StudioMode = 'design' | 'run' | 'code' | 'forge'

const MODE_META: Record<StudioMode, { label: string; hint: string; kbd: string }> = {
  design: { label: 'Design', hint: 'Capability graph · bind · Library drag', kbd: '1' },
  run: { label: 'Run', hint: 'Playground · multi-impl · trace', kbd: '2' },
  code: { label: 'Code', hint: 'Semantic export → ordinary Rust', kbd: '3' },
  forge: { label: 'Forge', hint: 'Add package/workspace → draft impls', kbd: '4' },
}

const MODE_ORDER: StudioMode[] = ['design', 'run', 'code', 'forge']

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
  /** Trust strip: admission overclaim + truthful artifact audit (P2). */
  const [trustAdmissionOk, setTrustAdmissionOk] = useState<boolean | null>(null)
  const [trustTruthfulOk, setTrustTruthfulOk] = useState<boolean | null>(null)
  const [trustHint, setTrustHint] = useState('')
  const [activePilot, setActivePilot] = useState<PilotId>('json')
  const [status, setStatus] = useState(() =>
    boot.fromSave ? `Restored local save (${loadMeta()?.savedAt ?? '…'})` : 'Ready',
  )
  const [validation, setValidation] = useState<ValidationReport | null>(null)
  const [runResult, setRunResult] = useState<RunResult | null>(null)
  const [compareReport, setCompareReport] = useState<ImplCompareReport | null>(null)
  const [inputJson, setInputJson] = useState('{"hello":"world"}')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<StudioMode>('design')
  const [codeText, setCodeText] = useState('')
  const [pendingPatch, setPendingPatch] = useState<GraphPatch | null>(null)
  const [intentText, setIntentText] = useState('install the pilot json pipeline')
  const [saveMeta, setSaveMeta] = useState<SaveMeta | null>(() => loadMeta())
  const [dirty, setDirty] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [protocolVersion, setProtocolVersion] = useState<string | null>(null)
  const [libReloadToken, setLibReloadToken] = useState(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  /** Height of bottom diagnostics / run-trace panel (px), user-resizable. */
  const [bottomH, setBottomH] = useState(() => {
    try {
      const n = Number(localStorage.getItem('loom-studio.bottomH'))
      // Cap restored height so a dragged-tall panel does not eat the canvas.
      if (Number.isFinite(n) && n >= 96 && n <= 320) return Math.round(n)
    } catch { /* ignore */ }
    return 140
  })
  /** Width of right Inspector panel (px), user-resizable. */
  const [insW, setInsW] = useState(() => {
    try {
      const n = Number(localStorage.getItem('loom-studio.insW'))
      if (Number.isFinite(n) && n >= 280 && n <= 520) return Math.round(n)
    } catch { /* ignore */ }
    return 340
  })
  const bottomDrag = useRef<{ startY: number; startH: number } | null>(null)
  const insDrag = useRef<{ startX: number; startW: number } | null>(null)

  const onBottomResizePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    bottomDrag.current = { startY: e.clientY, startH: bottomH }
  }, [bottomH])

  const onBottomResizePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const d = bottomDrag.current
    if (!d) return
    // Drag handle up → taller bottom panel
    const next = Math.min(520, Math.max(96, d.startH + (d.startY - e.clientY)))
    setBottomH(Math.round(next))
  }, [])

  const onBottomResizePointerUp = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!bottomDrag.current) return
    bottomDrag.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch { /* ignore */ }
    setBottomH(h => {
      try { localStorage.setItem('loom-studio.bottomH', String(h)) } catch { /* ignore */ }
      return h
    })
  }, [])

  const onInsResizePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    insDrag.current = { startX: e.clientX, startW: insW }
  }, [insW])

  const onInsResizePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const d = insDrag.current
    if (!d) return
    // Drag splitter left → wider inspector
    const next = Math.min(520, Math.max(280, d.startW + (d.startX - e.clientX)))
    setInsW(Math.round(next))
  }, [])

  const onInsResizePointerUp = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!insDrag.current) return
    insDrag.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch { /* ignore */ }
    setInsW(w => {
      try { localStorage.setItem('loom-studio.insW', String(w)) } catch { /* ignore */ }
      return w
    })
  }, [])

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
      if (ok && alive) {
        try {
          const res = await fetch('/api/v1/protocol', { cache: 'no-store' })
          if (res.ok) {
            const body = (await res.json()) as { protocol_version?: string }
            if (body.protocol_version) setProtocolVersion(body.protocol_version)
          }
        } catch {
          /* ignore */
        }
        // Trust strip (read-only registry audits) — fail soft when older server.
        try {
          const [adm, truth] = await Promise.all([
            registryAdmission(),
            registryTruthful(),
          ])
          if (!alive) return
          setTrustAdmissionOk(adm.ok !== false && adm.data?.ok !== false)
          setTrustTruthfulOk(truth.ok !== false && truth.data?.ok !== false)
          const over = adm.data?.overclaims ?? 0
          const under = adm.data?.underclaims ?? 0
          setTrustHint(
            `admission: ${adm.data?.checked ?? '?'} checked · over=${over} under=${under} · truthful: ${
              truth.data?.ok === false ? 'FAIL' : 'ok'
            }`,
          )
        } catch {
          if (alive) {
            setTrustAdmissionOk(null)
            setTrustTruthfulOk(null)
            setTrustHint('trust APIs unavailable (upgrade loom-server for P2)')
          }
        }
      } else if (alive) {
        setTrustAdmissionOk(null)
        setTrustTruthfulOk(null)
      }
    }
    void tick()
    const id = window.setInterval(tick, 8000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const t = e.target as HTMLElement | null
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
        e.preventDefault()
        setAboutOpen(true)
      }
      if (e.key === 'Escape' && aboutOpen) {
        setAboutOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [aboutOpen])

  const doRun = useCallback(async (projectOverride?: Project) => {
    const graph = projectOverride ?? project
    setBusy(true)
    setMode('run')
    try {
      const res = await runProject(graph, inputJson)
      setRunResult(res.data ?? null)
      const used = graph.instances
        .filter(i => i.implementation)
        .map(i => `${i.id}=${i.implementation}`)
        .slice(0, 4)
      const implNote = used.length ? ` · ${used.join(', ')}${used.length >= 4 ? '…' : ''}` : ''
      setStatus(res.ok ? `Run ok${implNote}` : `Run failed: ${res.diagnostics?.join('; ')}`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Run failed')
      setRunResult(null)
    } finally {
      setBusy(false)
    }
  }, [project, inputJson])

  /** Persist impl swap on the graph, then run (capability graph unchanged). */
  const onRunWithImplementation = useCallback((instanceId: string, impl: string | null) => {
    const next = selectImplementation(project, instanceId, impl)
    setProjectTracked(() => next)
    void doRun(next)
  }, [project, setProjectTracked, doRun])

  /**
   * Side-by-side re-run: each registered impl once via `impls` overrides.
   * Does not mutate the project graph. Timings are pilot UX, not Gate E.
   */
  const onCompareImplementations = useCallback(
    async (instanceId: string, implIds: string[]) => {
      if (implIds.length < 2) {
        setStatus('Need at least two implementations to compare')
        return
      }
      const inst = project.instances.find(i => i.id === instanceId)
      const capKey = inst
        ? `${inst.capability.id}@${inst.capability.version}`
        : instanceId
      setBusy(true)
      setMode('run')
      setStatus(`Comparing ${implIds.length} impls on ${instanceId}…`)
      const rows: ImplCompareRow[] = []
      let lastOk: RunResult | null = null
      try {
        for (const impl of implIds) {
          const t0 = performance.now()
          try {
            const res = await runProject(project, inputJson, { [instanceId]: impl })
            const wall_ms = performance.now() - t0
            const data = res.data ?? null
            const nodeErr = extractNodeError(data, instanceId)
            const ok = !!res.ok && !nodeErr
            if (ok && data) lastOk = data
            rows.push({
              implementation: impl,
              label: shortImplLabel(impl),
              ok,
              wall_ms,
              node_ms: extractNodeMs(data, instanceId),
              ran_as: extractRanAs(data, instanceId),
              error: nodeErr || (!res.ok ? res.diagnostics?.join('; ') : undefined),
              fingerprint: ok ? fingerprintOutputs(data?.outputs) : null,
              match_ref: null,
            })
          } catch (e) {
            const wall_ms = performance.now() - t0
            rows.push({
              implementation: impl,
              label: shortImplLabel(impl),
              ok: false,
              wall_ms,
              node_ms: null,
              error: e instanceof Error ? e.message : String(e),
              fingerprint: null,
              match_ref: null,
            })
          }
        }
        const report = buildCompareReport(instanceId, capKey, rows)
        setCompareReport(report)
        if (lastOk) setRunResult(lastOk)
        const okN = report.rows.filter(r => r.ok).length
        const fast = report.fastest ? shortImplLabel(report.fastest) : '—'
        setStatus(
          `Compare ${instanceId}: ${okN}/${report.rows.length} ok · ` +
            `${report.all_match ? 'outputs match' : 'outputs DIFFER'} · fastest ${fast}`,
        )
      } finally {
        setBusy(false)
      }
    },
    [project, inputJson],
  )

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
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        void doRun()
      }
      // Projection switch: 1–4 when not typing in a field
      const tag = (e.target as HTMLElement)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const idx = ['1', '2', '3', '4'].indexOf(e.key)
        if (idx >= 0) {
          e.preventDefault()
          setMode(MODE_ORDER[idx]!)
          setStatus(`${MODE_META[MODE_ORDER[idx]!].label} projection`)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection, project, setProjectTracked, doRun])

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

  /** Output type of active connect-from port (search-from-port filter). */
  const portTypeFilter = useMemo(() => {
    if (!connectFrom) return null
    const inst = project.instances.find(i => i.id === connectFrom.instance)
    if (!inst) return null
    const cap = findCapability(project, inst.capability)
    const port = cap?.outputs.find(p => p.id === connectFrom.port)
    return port ? typeKey(port.type) : null
  }, [connectFrom, project])

  const portFilterLabel = connectFrom
    ? `${connectFrom.instance}.${connectFrom.port}`
    : null

  const onPortClick = useCallback((path: PortPath, isOutput: boolean) => {
    if (isOutput) {
      setConnectFrom(path)
      const inst = project.instances.find(i => i.id === path.instance)
      const cap = inst ? findCapability(project, inst.capability) : undefined
      const port = cap?.outputs.find(p => p.id === path.port)
      const t = port ? typeKey(port.type) : '?'
      setStatus(
        `Connect from ${path.instance}.${path.port} (${t}) — click input, or pick a compatible cap in Library`,
      )
      return
    }
    if (!connectFrom) {
      setStatus('Select an output port first (green), then an input port — or use Library filter')
      return
    }
    setProjectTracked(p => connect(p, connectFrom, path))
    setConnectFrom(null)
    setStatus(`Bound ${connectFrom.instance}.${connectFrom.port} → ${path.instance}.${path.port}`)
  }, [connectFrom, project, setProjectTracked])

  const onAddCapability = (cap: Capability, position?: { x: number; y: number }) => {
    const from = connectFrom
    setProjectTracked(p => {
      const n = p.instances.length
      const fromInst = from ? p.instances.find(i => i.id === from.instance) : undefined
      const place = position
        ?? (fromInst?.ui
          ? { x: fromInst.ui.x + 260, y: fromInst.ui.y }
          : layoutFallback(n))
      const { project: withInst, instance } = addInstanceFromCapability(p, cap, place)
      let next = withInst
      // Auto-bind from active output port when types match (search-from-port).
      if (from && fromInst) {
        const srcCap = findCapability(next, fromInst.capability)
        const outPort = srcCap?.outputs.find(o => o.id === from.port)
        const inPort = outPort ? firstCompatibleInput(cap, outPort.type) : undefined
        if (inPort) {
          next = connect(next, from, { instance: instance.id, port: inPort.id })
          setStatus(`Added ${instance.id} · bound ${from.instance}.${from.port} → ${instance.id}.${inPort.id}`)
        } else {
          setStatus(`Added ${instance.id} (no compatible input for active port)`)
        }
      } else {
        setStatus(`Added ${instance.id}`)
      }
      setSelection({ type: 'instance', id: instance.id })
      return next
    })
    if (from) setConnectFrom(null)
  }

  /** Library drop onto a binding: splice when types allow. */
  const onDropOnEdge = useCallback(
    (cap: Capability, edge: EdgePorts, position: { x: number; y: number }) => {
      setMode('design')
      setProjectTracked(p => {
        const fromInst = p.instances.find(i => i.id === edge.from.instance)
        const toInst = p.instances.find(i => i.id === edge.to.instance)
        const mid = midpointPosition(
          fromInst?.ui,
          toInst?.ui,
          position,
        )
        // Nudge so the card sits on the edge corridor, not under ports.
        const place = {
          x: Math.max(8, mid.x - 40),
          y: Math.max(8, mid.y - 20),
        }
        const result = insertCapabilityOnEdge(p, cap, edge, place)
        setStatus(result.message)
        setSelection({ type: 'instance', id: result.instanceId })
        setConnectFrom(null)
        return result.project
      })
    },
    [setProjectTracked],
  )

  const doSave = () => {
    const meta = saveProject(project)
    setSaveMeta(meta)
    setDirty(false)
    setStatus(`Saved ${new Date(meta.savedAt).toLocaleTimeString()}`)
  }

  const doLoadPilot = (which: PilotId = 'json') => {
    if (dirty && !window.confirm('Discard unsaved changes and load pilot fixture?')) return
    const pilot = PILOTS[which]
    setActivePilot(which)
    setProject(ensurePositions(pilot.fixture))
    setInputJson(pilot.defaultInput)
    setDirty(true)
    setRunResult(null)
    setValidation(null)
    setCodeText('')
    setPendingPatch(null)
    setStatus(
      `Loaded ${pilot.label} (${pilot.family} · Domain ${pilot.domain}) — ${pilot.notes}`,
    )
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
      // Relative to current canvas — empty graph gets full pilot; full pilot → 0 ops.
      const res = await proposePatch(project)
      if (!res.data) throw new Error(res.diagnostics?.join('; ') || 'propose failed')
      setPendingPatch(res.data)
      const n = res.data.ops.length
      setStatus(
        n === 0
          ? `GraphPatch: already matches pilot (${res.data.rationale || 'no ops'})`
          : `GraphPatch relative (${n} ops) — Accept or Reject`,
      )
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Propose failed')
    } finally {
      setBusy(false)
    }
  }

  const doProposeIntent = async () => {
    const intent = intentText.trim()
    if (!intent) {
      setStatus('Enter an intent (e.g. “install pilot”, “use pretty serialize”)')
      return
    }
    setBusy(true)
    try {
      const res = await proposeIntent(project, intent)
      if (!res.data?.patch) throw new Error(res.diagnostics?.join('; ') || 'intent propose failed')
      setPendingPatch(res.data.patch)
      const n = res.data.patch.ops.length
      const src = res.data.source
      const dry = res.data.dry_run_ok ? 'dry-run ok' : `dry-run issues: ${(res.data.dry_run_errors ?? []).join('; ')}`
      setStatus(
        n === 0
          ? `Intent (${src}): no ops — ${res.data.patch.rationale || dry}`
          : `Intent (${src}): ${n} ops · ${dry} — Accept or Reject`,
      )
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Intent propose failed')
    } finally {
      setBusy(false)
    }
  }

  const doAcceptPatch = async () => {
    if (!pendingPatch) return
    if (pendingPatch.ops.length === 0) {
      setPendingPatch(null)
      setStatus('Nothing to apply (already matches pilot)')
      return
    }
    setBusy(true)
    try {
      // Relative propose should only add missing ids. If an add still collides
      // (stale patch / non-relative), fall back to replace-base with confirm.
      const addIds = new Set(
        pendingPatch.ops
          .map(op => {
            if (op && typeof op === 'object' && (op as { op?: string }).op === 'add_instance') {
              return (op as { instance?: { id?: string } }).instance?.id
            }
            return undefined
          })
          .filter((id): id is string => !!id),
      )
      const conflicts = project.instances.some(i => addIds.has(i.id))
      let base: Project = project
      if (conflicts) {
        if (!window.confirm('This patch reuses node ids already on the canvas. Replace the current graph?')) {
          setStatus('Apply cancelled')
          return
        }
        base = {
          schema_version: project.schema_version || 'wvx.project.v0.1',
          id: project.id,
          name: project.name,
          entrypoint: null,
          instances: [],
          bindings: [],
          capabilities: [],
          metadata: project.metadata,
        }
      }

      const res = await applyPatch(base, pendingPatch)
      if (!res.data) throw new Error(res.diagnostics?.join('; ') || 'apply failed')
      setProjectTracked(ensurePositions(res.data.project))
      setValidation(res.data.validation)
      setPendingPatch(null)
      setStatus(
        res.ok
          ? `Applied ${res.data.applied_ops} patch ops${conflicts ? ' (graph replaced)' : ''}`
          : 'Patch applied with validation errors',
      )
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
        <div className="brand" title="Loom Studio">LX</div>
        <div className="brand-text">
          <strong>Loom Studio</strong>
          <span>{project.name}</span>
        </div>
        <span className="chip warn" title={`Studio ${STUDIO_VERSION}`}>
          {STUDIO_CHANNEL}
        </span>
        <span
          className={`chip ${serverOk ? 'ok' : serverOk === false ? 'bad' : 'warn'}`}
          title={protocolVersion ? `protocol ${protocolVersion}` : 'loom-server HTTP API'}
        >
          {serverOk === null ? 'server…' : serverOk ? 'loom-server' : 'offline'}
        </span>
        <span className="chip" title="WVX instances on the canvas">
          {project.instances.length} nodes
        </span>
        <span className={`chip${dirty ? ' warn' : ' ok'}`}>{dirty ? 'unsaved' : 'saved'}</span>
        {serverOk && trustAdmissionOk !== null && (
          <span
            className={`chip ${trustAdmissionOk ? 'ok' : 'bad'}`}
            title={trustHint || 'Registry admission audit (overclaim check)'}
          >
            admit {trustAdmissionOk ? 'ok' : 'fail'}
          </span>
        )}
        {serverOk && trustTruthfulOk !== null && (
          <span
            className={`chip ${trustTruthfulOk ? 'ok' : 'bad'}`}
            title={trustHint || 'Truthful registry (artifacts for conformant+)'}
          >
            truthful {trustTruthfulOk ? 'ok' : 'fail'}
          </span>
        )}
        {allDiagnostics.some(d => d.severity === 'error') && (
          <span className="chip bad">{allDiagnostics.filter(d => d.severity === 'error').length} errors</span>
        )}
        <div className="spacer" />
        <span className="muted status-line" title="Status">
          {status}
          {saveMeta && !dirty ? ` · ${new Date(saveMeta.savedAt).toLocaleTimeString()}` : ''}
        </span>
        <button
          type="button"
          className="btn"
          onClick={() => setAboutOpen(true)}
          title="About Loom Studio (?)"
        >
          About
        </button>
      </header>

      {serverOk === false && (
        <div className="offline-banner" role="alert">
          <strong>loom-server unreachable</strong>
          <span>
            Start API (beta):
            {' '}
            <code>cd weavatrix-loom ; powershell -File ./scripts/dev-server.ps1</code>
            {' '}
            then reload. Studio is HTTP-only (session token auto-bootstrap). Library needs the
            Registry; Forge needs host paths.
          </span>
        </div>
      )}

      <AboutModal
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        serverOk={serverOk}
        protocolVersion={protocolVersion}
      />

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
        <div className="mode-tabs" role="tablist" aria-label="Projections">
          {MODE_ORDER.map(m => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className={`tool${mode === m ? ' active' : ''}`}
              title={`${MODE_META[m].hint} (key ${MODE_META[m].kbd})`}
              onClick={() => {
                setMode(m)
                setStatus(`${MODE_META[m].label} projection`)
              }}
            >
              <span className="mode-kbd">{MODE_META[m].kbd}</span>
              {MODE_META[m].label}
            </button>
          ))}
        </div>
        <span className="mode-hint muted" title="Keys 1–4 switch mode · ? opens About">
          {MODE_META[mode].hint}
        </span>
        <label className="pilot-select" title="Multi-domain pilot fixtures (P2)">
          <span className="muted">Pilot</span>
          <select
            disabled={busy}
            value={activePilot}
            onChange={e => doLoadPilot(e.target.value as PilotId)}
            aria-label="Load multi-domain pilot"
          >
            {(Object.keys(PILOTS) as PilotId[]).map(id => (
              <option key={id} value={id} title={PILOTS[id].notes}>
                {PILOTS[id].label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => doLoadPilot(activePilot)}
          title={`Reload ${PILOTS[activePilot].label}: ${PILOTS[activePilot].notes}`}
        >
          Load pilot
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={doSave} title="Save to browser local storage (Ctrl+S)">
          Save
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => downloadProjectFile(project)}
          title="Download project as .wvx.json"
        >
          Download
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          title="Import a .wvx.json project file"
        >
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
        <button
          type="button"
          className="btn"
          disabled={busy || !serverOk}
          onClick={() => void doValidate()}
          title="Structural + type validation via loom-server"
        >
          Validate
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={busy || !serverOk}
          onClick={() => void doRun()}
          title="Run playground (Ctrl+Enter)"
        >
          Run
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy || !serverOk}
          onClick={() => void doExport()}
          title="Semantic compile to ordinary Rust (Code mode)"
        >
          Export Rust
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy || !serverOk}
          onClick={() => void doProposePatch()}
          title="Relative GraphPatch vs pilot recipe (review before Accept)"
        >
          Propose patch
        </button>
        <label className="muted intent-field" title="Natural language → GraphPatch ops only (never evidence)">
          intent
          <input
            className="intent-input"
            value={intentText}
            onChange={e => setIntentText(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void doProposeIntent()
            }}
            placeholder="install pilot / pretty serialize…"
            disabled={busy || !serverOk}
          />
        </label>
        <button
          type="button"
          className="btn primary"
          disabled={busy || !serverOk}
          onClick={() => void doProposeIntent()}
          title="Heuristic offline; optional LLM if loom-server has XAI_API_KEY. Ops only — not admit."
        >
          Propose intent
        </button>
        <button
          type="button"
          className="btn"
          title="Spread nodes for readability (semantic graph layout)"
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
        {mode !== 'code' && mode !== 'forge' && (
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

      <div className="main-stack" style={{ ['--bottom-h' as string]: `${bottomH}px` }}>
        {mode === 'code' ? (
          <div className="code-panel">
            <div className="code-toolbar">
              <span className="muted">
                Semantic export (ordinary Rust). Mapping: WVX instance → adapter → call. Not a crate
                browser.
              </span>
              <button type="button" className="btn" disabled={busy || !serverOk} onClick={() => void doExport()}>
                Refresh export
              </button>
            </div>
            <pre>
              {codeText ||
                '// Click “Export Rust” or “Refresh export” to load generated pipeline sources.'}
            </pre>
          </div>
        ) : mode === 'forge' ? (
          <ForgePanel
            serverOk={serverOk}
            onStatus={setStatus}
            onRegistryChanged={() => {
              setLibReloadToken(t => t + 1)
              setStatus('Registry candidates updated — Library reloaded')
            }}
          />
        ) : (
          <div
            className="workspace"
            style={{ ['--ins-w' as string]: `${insW}px` }}
          >
            <LibraryPanel
              onAdd={onAddCapability}
              serverOk={serverOk}
              portTypeFilter={portTypeFilter}
              portFilterLabel={portFilterLabel}
              reloadToken={libReloadToken}
              onClearPortFilter={() => {
                setConnectFrom(null)
                setStatus('Port filter cleared')
              }}
              onOpenForge={() => {
                setMode('forge')
                setStatus('Forge — add a package or workspace path on the loom-server host')
              }}
            />
            <GraphCanvas
              project={project}
              selection={selection}
              connectFrom={connectFrom}
              runHighlight={runHighlight}
              edgeErrors={edgeErrors}
              projection={mode === 'run' ? 'run' : 'design'}
              onSelect={setSelection}
              onMove={(id, pos) => setProjectTracked(p => setInstancePosition(p, id, pos))}
              onPortClick={onPortClick}
              onDisconnect={(from, to) => {
                setProjectTracked(p => disconnect(p, from, to))
                setSelection(null)
                setStatus('Binding removed')
              }}
              onDropCapability={(cap, pos) => onAddCapability(cap, pos)}
              onDropOnEdge={onDropOnEdge}
            />
            <div
              className="h-splitter"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize inspector"
              aria-valuenow={insW}
              aria-valuemin={280}
              aria-valuemax={520}
              tabIndex={0}
              onPointerDown={onInsResizePointerDown}
              onPointerMove={onInsResizePointerMove}
              onPointerUp={onInsResizePointerUp}
              onPointerCancel={onInsResizePointerUp}
              onKeyDown={e => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault()
                  setInsW(w => {
                    const n = Math.min(520, w + 16)
                    try { localStorage.setItem('loom-studio.insW', String(n)) } catch { /* ignore */ }
                    return n
                  })
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault()
                  setInsW(w => {
                    const n = Math.max(280, w - 16)
                    try { localStorage.setItem('loom-studio.insW', String(n)) } catch { /* ignore */ }
                    return n
                  })
                }
              }}
            >
              <span className="h-splitter-grip" aria-hidden />
            </div>
            <Inspector
              project={project}
              selection={selection}
              serverOk={serverOk}
              busy={busy}
              compareReport={compareReport}
              onSelectImplementation={(id, impl) => setProjectTracked(p => selectImplementation(p, id, impl))}
              onUpdateConfig={(id, config) => setProjectTracked(p => updateInstanceConfig(p, id, config))}
              onDeleteInstance={id => {
                setProjectTracked(p => removeInstance(p, id))
                setSelection(null)
              }}
              onRunWithImplementation={onRunWithImplementation}
              onCompareImplementations={onCompareImplementations}
            />
          </div>
        )}

        <div
          className="v-splitter"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize diagnostics panel"
          aria-valuenow={bottomH}
          aria-valuemin={96}
          aria-valuemax={520}
          tabIndex={0}
          onPointerDown={onBottomResizePointerDown}
          onPointerMove={onBottomResizePointerMove}
          onPointerUp={onBottomResizePointerUp}
          onPointerCancel={onBottomResizePointerUp}
          onKeyDown={e => {
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setBottomH(h => {
                const n = Math.min(520, h + 16)
                try { localStorage.setItem('loom-studio.bottomH', String(n)) } catch { /* ignore */ }
                return n
              })
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setBottomH(h => {
                const n = Math.max(96, h - 16)
                try { localStorage.setItem('loom-studio.bottomH', String(n)) } catch { /* ignore */ }
                return n
              })
            }
          }}
        >
          <span className="v-splitter-grip" aria-hidden />
        </div>

        <div className="bottom">
          <section>
            <h3>{mode === 'run' ? 'Run trace' : 'Diagnostics'}</h3>
            {mode === 'run' && !runResult && (
              <p className="muted">Run the graph to see per-node timings and implementations.</p>
            )}
            {mode === 'run' && runResult?.traces.map(t => (
              <div key={`${t.instance_id}-${t.capability}`} className="trace-row">
                <span className="ms">{t.duration_ms.toFixed(2)} ms</span>
                <span className={t.error ? 'danger' : 'ok'}>{t.error ? 'ERR' : 'ok'}</span>
                <span>{t.instance_id}</span>
                <span className="muted">{t.implementation || t.capability}</span>
              </div>
            ))}
            {mode === 'run' && compareReport && (
              <div className="compare-bottom">
                <p className="muted" style={{ marginTop: 10 }}>
                  Last compare · <code>{compareReport.instance_id}</code>
                  {compareReport.all_match ? (
                    <span className="ok"> · outputs match</span>
                  ) : (
                    <span className="danger"> · outputs differ</span>
                  )}
                </p>
                {compareReport.rows.map(r => (
                  <div key={r.implementation} className="trace-row">
                    <span className="ms">
                      {r.node_ms != null ? `${r.node_ms.toFixed(2)} ms` : '—'}
                    </span>
                    <span className={r.ok ? 'ok' : 'danger'}>{r.ok ? 'ok' : 'ERR'}</span>
                    <span title={r.implementation}>
                      {r.label}
                      {compareReport.fastest === r.implementation && r.ok ? ' ★' : ''}
                    </span>
                    <span className="muted">
                      wall {r.wall_ms.toFixed(0)} ms
                      {r.match_ref === false ? ' · ≠ ref' : r.match_ref ? ' · ≡' : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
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
    </div>
  )
}
