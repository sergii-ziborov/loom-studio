import { useEffect, useMemo, useState } from 'react'
import {
  forgeCargoSearch,
  forgeCompile,
  forgeDraft,
  forgeDraftFacts,
  forgeExtract,
  forgeFacts,
  forgeGateC,
  forgeInventory,
  forgeMatch,
  forgeMatchFacts,
  forgeRegisterCandidates,
  forgeWorkspaceRoots,
  type AdapterDraft,
  type ApiCandidate,
  type CargoSearchHit,
  type CompileBatchReport,
  type DraftReport,
  type ExtractReport,
  type GateCReport,
  type InventoryReport,
  type MatchReport,
  type PackageInventory,
  type RegisterCandidatesReport,
} from '../api/client'

const PATH_KEY = 'loom-studio.forge.path'
const OUT_KEY = 'loom-studio.forge.out_dir'
const WS_KEY = 'loom-studio.forge.workspace'

interface Props {
  serverOk: boolean | null
  onStatus: (msg: string) => void
  /** Called after candidates are written to the local registry. */
  onRegistryChanged?: () => void
}

function loadKey(key: string, fallback = '') {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

export function ForgePanel({ serverOk, onStatus, onRegistryChanged }: Props) {
  const [path, setPath] = useState(() => loadKey(PATH_KEY))
  const [outDir, setOutDir] = useState(() => loadKey(OUT_KEY))
  const [workspace, setWorkspace] = useState(() => loadKey(WS_KEY))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [inventory, setInventory] = useState<InventoryReport | null>(null)
  const [extract, setExtract] = useState<ExtractReport | null>(null)
  const [drafts, setDrafts] = useState<DraftReport | null>(null)
  const [matches, setMatches] = useState<MatchReport | null>(null)
  const [compile, setCompile] = useState<CompileBatchReport | null>(null)
  const [gateC, setGateC] = useState<GateCReport | null>(null)
  const [registerReport, setRegisterReport] = useState<RegisterCandidatesReport | null>(null)
  const [selectedDraft, setSelectedDraft] = useState<AdapterDraft | null>(null)
  const [nameFilter, setNameFilter] = useState('')
  const [selectedPkg, setSelectedPkg] = useState<string | null>(null)
  const [kindFilter, setKindFilter] = useState<string>('all')
  const [q, setQ] = useState('')
  const [runCheck, setRunCheck] = useState(true)
  const [onlyMatched, setOnlyMatched] = useState(true)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [pkgFilter, setPkgFilter] = useState('')
  const [cargoQ, setCargoQ] = useState('')
  const [cargoHits, setCargoHits] = useState<CargoSearchHit[]>([])
  const [cargoNotes, setCargoNotes] = useState<string[]>([])
  const [cargoBusy, setCargoBusy] = useState(false)
  const [roots, setRoots] = useState<string[]>([])
  /** Weavatrix facts JSON paste (wvx.facts.v0.1) — preferred over bootstrap AST. */
  const [factsJson, setFactsJson] = useState('')

  useEffect(() => {
    try {
      if (path.trim()) localStorage.setItem(PATH_KEY, path.trim())
    } catch { /* ignore */ }
  }, [path])

  useEffect(() => {
    try {
      if (outDir.trim()) localStorage.setItem(OUT_KEY, outDir.trim())
    } catch { /* ignore */ }
  }, [outDir])

  useEffect(() => {
    try {
      if (workspace.trim()) localStorage.setItem(WS_KEY, workspace.trim())
    } catch { /* ignore */ }
  }, [workspace])

  useEffect(() => {
    if (serverOk !== true) return
    void forgeWorkspaceRoots()
      .then(r => setRoots(r.data?.roots ?? []))
      .catch(() => setRoots([]))
  }, [serverOk])

  // Debounced crates.io search
  useEffect(() => {
    if (serverOk !== true) return
    const q = cargoQ.trim()
    if (q.length < 2) {
      setCargoHits([])
      setCargoNotes([])
      return
    }
    const t = window.setTimeout(() => {
      setCargoBusy(true)
      void forgeCargoSearch(q, 8)
        .then(r => {
          setCargoHits(r.data?.hits ?? [])
          setCargoNotes(r.data?.notes ?? [])
          if (!r.ok && r.diagnostics?.length) {
            setError(r.diagnostics.join('; '))
          }
        })
        .catch(e => {
          setCargoHits([])
          setCargoNotes([e instanceof Error ? e.message : 'cargo search failed'])
        })
        .finally(() => setCargoBusy(false))
    }, 400)
    return () => window.clearTimeout(t)
  }, [cargoQ, serverOk])

  const pkgOrPath = () => (selectedPkg ?? path).trim()

  const filteredPackages = useMemo(() => {
    if (!inventory) return [] as PackageInventory[]
    const tokens = pkgFilter
      .toLowerCase()
      .split(/\s+/)
      .map(t => t.trim())
      .filter(Boolean)
    if (tokens.length === 0) return inventory.packages
    return inventory.packages.filter(p => {
      const hay = `${p.name} ${p.path} ${p.description ?? ''} ${p.version}`.toLowerCase()
      return tokens.every(t => hay.includes(t))
    })
  }, [inventory, pkgFilter])

  const pickCargoHit = (hit: CargoSearchHit) => {
    setNameFilter(hit.name)
    if (hit.local_path) {
      setPath(hit.local_path)
      setSelectedPkg(hit.local_path)
      onStatus(
        `Cargo: ${hit.name}@${hit.version} → local cache path set. Run Inventory.`,
      )
    } else {
      onStatus(
        `Cargo: ${hit.name}@${hit.version} — no local cache path. Point Path at a checkout or cargo vendor, then Inventory.`,
      )
    }
  }

  const runInventory = async () => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    const p = path.trim()
    if (!p) {
      setError('Enter an absolute path to a crate or Cargo workspace on the machine running loom-server')
      return
    }
    setBusy(true)
    setError('')
    setExtract(null)
    setDrafts(null)
    setMatches(null)
    setCompile(null)
    setSelectedDraft(null)
    try {
      const res = await forgeInventory(p)
      if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'inventory failed')
      setInventory(res.data)
      setSelectedPkg(res.data.packages[0]?.path ?? null)
      setStep(2)
      setRegisterReport(null)
      if (!workspace.trim()) setWorkspace(p)
      onStatus(`Forge inventory: ${res.data.packages.length} package(s) under ${res.data.root}`)
    } catch (e) {
      setInventory(null)
      setError(e instanceof Error ? e.message : 'Inventory failed')
      onStatus(e instanceof Error ? e.message : 'Inventory failed')
    } finally {
      setBusy(false)
    }
  }

  const runExtract = async (pkgPath?: string) => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    const p = (pkgPath ?? selectedPkg ?? path).trim()
    if (!p) {
      setError('Select a package or enter a path')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await forgeExtract(p)
      if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'extract failed')
      setExtract(res.data)
      setDrafts(null)
      setMatches(null)
      setCompile(null)
      setSelectedDraft(null)
      const ast = res.data.files_ast ?? 0
      const line = res.data.files_line_fallback ?? 0
      onStatus(
        `Forge extract: ${res.data.candidates.length} candidate(s) in ${res.data.package_name}` +
          (ast || line ? ` · AST files=${ast} line_fallback=${line}` : ''),
      )
    } catch (e) {
      setExtract(null)
      setError(e instanceof Error ? e.message : 'Extract failed')
      onStatus(e instanceof Error ? e.message : 'Extract failed')
    } finally {
      setBusy(false)
    }
  }

  const runMatch = async () => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    const p = pkgOrPath()
    if (!p) {
      setError('Select a package or enter a path')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await forgeMatch(p)
      if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'match failed')
      setMatches(res.data)
      const reused = res.data.matches.filter(m =>
        m.mapping.kind === 'exact_shape' || m.mapping.kind === 'compatible_shape',
      ).length
      onStatus(
        `Forge match: ${res.data.matches.length} fn(s) · ontology=${res.data.ontology_size} · reuses=${reused}`,
      )
    } catch (e) {
      setMatches(null)
      setError(e instanceof Error ? e.message : 'Match failed')
      onStatus(e instanceof Error ? e.message : 'Match failed')
    } finally {
      setBusy(false)
    }
  }

  /** Preferred path: Weavatrix facts JSON → extract / match / draft (ADR-0012). */
  const runFactsPipeline = async (mode: 'ingest' | 'match' | 'draft') => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    const raw = factsJson.trim()
    if (!raw) {
      setError('Paste a Weavatrix facts JSON document (schema wvx.facts.v0.1)')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (mode === 'ingest') {
        const res = await forgeFacts({ facts_json: raw })
        if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'facts ingest failed')
        setExtract(res.data)
        setMatches(null)
        setDrafts(null)
        setStep(2)
        onStatus(
          `Weavatrix facts → ${res.data.candidates.length} candidate(s) · ${res.data.package_name} · ${res.data.status}`,
        )
        return
      }
      if (mode === 'match') {
        const res = await forgeMatchFacts({ facts_json: raw })
        if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'facts match failed')
        setMatches(res.data)
        setStep(2)
        const reused = res.data.matches.filter(
          m => m.mapping.kind === 'exact_shape' || m.mapping.kind === 'compatible_shape',
        ).length
        onStatus(
          `Facts match: ${res.data.matches.length} fn(s) · ontology=${res.data.ontology_size} · reuses=${reused}`,
        )
        return
      }
      const res = await forgeDraftFacts({
        facts_json: raw,
        name: nameFilter.trim() || undefined,
        out_dir: outDir.trim() || undefined,
      })
      if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'facts draft failed')
      setDrafts(res.data)
      setStep(3)
      onStatus(`Facts draft: ${res.data.drafts.length} draft(s) · ${res.data.package_name}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Facts pipeline failed')
      onStatus(e instanceof Error ? e.message : 'Facts pipeline failed')
    } finally {
      setBusy(false)
    }
  }

  const runDraft = async () => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    const p = pkgOrPath()
    if (!p) {
      setError('Select a package or enter a path')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await forgeDraft(p, {
        name: nameFilter.trim() || undefined,
      })
      if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'draft failed')
      setDrafts(res.data)
      setSelectedDraft(res.data.drafts[0] ?? null)
      setStep(3)
      const reused = res.data.drafts.filter(d =>
        d.mapping_kind === 'exact_shape' || d.mapping_kind === 'compatible_shape',
      ).length
      onStatus(
        `Forge draft: ${res.data.drafts.length} adapter draft(s) · ${res.data.status} · ontology_reuse=${reused}`,
      )
    } catch (e) {
      setDrafts(null)
      setSelectedDraft(null)
      setError(e instanceof Error ? e.message : 'Draft failed')
      onStatus(e instanceof Error ? e.message : 'Draft failed')
    } finally {
      setBusy(false)
    }
  }

  /** Draft + write matching implementations into registry-dev as candidates (not admitted). */
  const runRegisterCandidates = async () => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    const p = pkgOrPath()
    if (!p) {
      setError('Select a package or enter a path')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await forgeRegisterCandidates(p, {
        name: nameFilter.trim() || undefined,
        only_matched: onlyMatched,
      })
      if (!res.ok || !res.data) {
        throw new Error(res.diagnostics?.join('; ') || 'register-candidates failed')
      }
      setRegisterReport(res.data)
      setStep(3)
      onStatus(
        `Registered ${res.data.installed.length} candidate(s) · skipped ${res.data.skipped.length} · package ${res.data.package_name}`,
      )
      onRegistryChanged?.()
    } catch (e) {
      setRegisterReport(null)
      setError(e instanceof Error ? e.message : 'Register failed')
      onStatus(e instanceof Error ? e.message : 'Register failed')
    } finally {
      setBusy(false)
    }
  }

  const runCompile = async () => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    const p = pkgOrPath()
    const out = outDir.trim()
    if (!p) {
      setError('Select a package or enter a path')
      return
    }
    if (!out) {
      setError('Enter compile out_dir (absolute path on loom-server host, under workspace roots)')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await forgeCompile(p, out, {
        name: nameFilter.trim() || undefined,
        check: runCheck,
      })
      if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'compile failed')
      setCompile(res.data)
      const ok = res.data.adapters.filter(a => a.compile_ok === true).length
      onStatus(
        `Forge compile: ${res.data.adapters.length} adapter(s) · rate=${res.data.compile_rate.toFixed(2)} · ok=${ok}` +
          (runCheck ? ' (cargo check)' : ' (write only)'),
      )
    } catch (e) {
      setCompile(null)
      setError(e instanceof Error ? e.message : 'Compile failed')
      onStatus(e instanceof Error ? e.message : 'Compile failed')
    } finally {
      setBusy(false)
    }
  }

  const runGateC = async () => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await forgeGateC({
        workspace: workspace.trim() || path.trim() || undefined,
        check: runCheck,
      })
      if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'gate-c failed')
      setGateC(res.data)
      onStatus(
        `Gate C pilot: go=${res.data.pilot_go} · extract=${res.data.extraction_recall.toFixed(2)} · map=${res.data.mapping_accuracy.toFixed(2)} · compile=${res.data.compile_rate.toFixed(2)}`,
      )
    } catch (e) {
      setGateC(null)
      setError(e instanceof Error ? e.message : 'Gate C failed')
      onStatus(e instanceof Error ? e.message : 'Gate C failed')
    } finally {
      setBusy(false)
    }
  }

  const downloadDraft = (d: AdapterDraft) => {
    const blob = new Blob(
      [
        `// ${d.implementation_id}\n`,
        `// status: ${d.status}\n\n`,
        `// --- capability.json ---\n${d.capability_json}\n\n`,
        `// --- implementation.json ---\n${d.implementation_json}\n\n`,
        `// --- adapter_stub.rs ---\n${d.adapter_stub_rs}\n`,
      ],
      { type: 'text/plain;charset=utf-8' },
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${d.implementation_id.replace(/[@/\\:]/g, '_')}.draft.txt`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const filteredCandidates = useMemo(() => {
    if (!extract) return [] as ApiCandidate[]
    const tokens = q
      .toLowerCase()
      .split(/[\s,]+/)
      .map(t => t.trim())
      .filter(Boolean)
    return extract.candidates.filter(c => {
      if (kindFilter !== 'all' && c.kind !== kindFilter) return false
      if (tokens.length === 0) return true
      const hay = `${c.name} ${c.kind} ${c.signature} ${c.path} ${c.module_path ?? ''}`.toLowerCase()
      return tokens.every(t => hay.includes(t))
    })
  }, [extract, kindFilter, q])

  const kinds = useMemo(() => {
    if (!extract) return [] as string[]
    return [...new Set(extract.candidates.map(c => c.kind))].sort()
  }, [extract])

  const disabled = busy || serverOk !== true
  const hasPkg = Boolean(selectedPkg || path.trim())

  return (
    <div className="forge-panel" aria-label="Loom Forge">
      <div className="forge-toolbar">
        <div className="forge-intro">
          <strong>Forge · connect Cargo path</strong>
          <span className="muted">
            Wizard: <strong>1 path</strong> → <strong>2 inventory</strong> →{' '}
            <strong>3 draft / register candidates</strong>. Path is on the{' '}
            <code>loom-server</code> host. Register writes <em>candidate</em> implementations under
            existing capabilities (Library reload) — never admits. Not a crates dump into Library.
          </span>
          <div className="forge-steps" aria-label="Forge steps">
            <span className={step >= 1 ? 'on' : ''}>1 Source</span>
            <span className={step >= 2 ? 'on' : ''}>2 Inventory</span>
            <span className={step >= 3 ? 'on' : ''}>3 Draft / register</span>
          </div>
        </div>
        <label className="forge-path">
          <span className="muted">Package or workspace path (server host)</span>
          <input
            type="text"
            value={path}
            placeholder="Absolute path: C:\…\my-crate or Cargo workspace root"
            onChange={e => setPath(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void runInventory()
            }}
            disabled={disabled}
            title="Resolved on loom-server, not in the browser. Workspace inventory includes every member crate."
          />
        </label>
        {roots.length > 0 && (
          <div className="forge-presets" aria-label="Path presets">
            {roots.slice(0, 4).map(r => (
              <button
                key={r}
                type="button"
                className="btn forge-preset"
                disabled={disabled}
                title={r}
                onClick={() => {
                  setPath(r)
                  onStatus(`Path preset: ${r}`)
                }}
              >
                {r.split(/[/\\]/).filter(Boolean).slice(-2).join('/')}
              </button>
            ))}
          </div>
        )}

        <label className="forge-field">
          <span className="muted">
            Weavatrix facts JSON <strong>(preferred)</strong> — schema{' '}
            <code>wvx.facts.v0.1</code>
          </span>
          <textarea
            className="forge-facts-ta"
            value={factsJson}
            onChange={e => setFactsJson(e.target.value)}
            placeholder='{"schema_version":"wvx.facts.v0.1","source":"weavatrix","package_name":"…","entities":[…]}'
            disabled={disabled}
            rows={5}
            spellCheck={false}
            title="Paste Weavatrix code-facts export. Skips bootstrap Cargo/AST extract (ADR-0012)."
          />
        </label>
        <div className="forge-actions forge-facts-actions">
          <button
            type="button"
            className="btn primary"
            disabled={disabled}
            onClick={() => void runFactsPipeline('ingest')}
            title="Facts → candidate extract (no path walk)"
          >
            Ingest facts
          </button>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            onClick={() => void runFactsPipeline('match')}
            title="Facts → FORGE-007 ontology match"
          >
            Match facts
          </button>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            onClick={() => void runFactsPipeline('draft')}
            title="Facts → adapter drafts (inventory_only)"
          >
            Draft from facts
          </button>
        </div>
        <label className="forge-path">
          <span className="muted">
            crates.io search (interactive){cargoBusy ? ' · …' : ''}
          </span>
          <input
            type="search"
            value={cargoQ}
            placeholder="e.g. serde_json, bytes, tokio…"
            onChange={e => setCargoQ(e.target.value)}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            title="Uses host cargo search. Hits with a local cache path can Inventory immediately."
          />
        </label>
        {cargoHits.length > 0 && (
          <ul className="forge-cargo-hits" aria-label="crates.io results">
            {cargoHits.map(h => (
              <li key={`${h.name}@${h.version}`}>
                <button
                  type="button"
                  className={`forge-cargo-hit${h.local_path ? ' cached' : ''}`}
                  disabled={disabled}
                  onClick={() => pickCargoHit(h)}
                  title={
                    h.local_path
                      ? `Local: ${h.local_path}`
                      : 'Not in local cargo cache — set a path manually after checkout'
                  }
                >
                  <strong>
                    {h.name}
                    <span className="muted"> @{h.version}</span>
                  </strong>
                  <span className="muted forge-cargo-desc">{h.description || '—'}</span>
                  <em>{h.local_path ? 'local cache · click → Inventory path' : 'crates.io only · need path'}</em>
                </button>
              </li>
            ))}
          </ul>
        )}
        {cargoNotes.length > 0 && cargoQ.trim().length >= 2 && (
          <p className="muted forge-cargo-notes">{cargoNotes.join(' · ')}</p>
        )}
        <label className="forge-path">
          <span className="muted">Draft / compile name filter</span>
          <input
            type="text"
            value={nameFilter}
            placeholder="optional fn name substring"
            onChange={e => setNameFilter(e.target.value)}
            disabled={disabled}
          />
        </label>
        <label className="forge-path">
          <span className="muted">Compile out_dir (host)</span>
          <input
            type="text"
            value={outDir}
            placeholder="C:\temp\loom-forge-adapters"
            onChange={e => setOutDir(e.target.value)}
            disabled={disabled}
          />
        </label>
        <label className="forge-path">
          <span className="muted">Gate C workspace (optional)</span>
          <input
            type="text"
            value={workspace}
            placeholder="defaults to Path / monorepo root on server"
            onChange={e => setWorkspace(e.target.value)}
            disabled={disabled}
          />
        </label>
        <label className="forge-check">
          <input
            type="checkbox"
            checked={runCheck}
            onChange={e => setRunCheck(e.target.checked)}
            disabled={disabled}
          />
          <span className="muted">cargo check (compile / Gate C)</span>
        </label>
        <label className="forge-check">
          <input
            type="checkbox"
            checked={onlyMatched}
            onChange={e => setOnlyMatched(e.target.checked)}
            disabled={disabled}
          />
          <span className="muted" title="Only register drafts that map onto an existing capability">
            only matched caps
          </span>
        </label>
        <div className="forge-actions">
          <button type="button" className="btn primary" disabled={disabled} onClick={() => void runInventory()}>
            1 · Inventory
          </button>
          <button
            type="button"
            className="btn"
            disabled={disabled || !hasPkg}
            onClick={() => void runExtract()}
          >
            Extract
          </button>
          <button
            type="button"
            className="btn"
            disabled={disabled || !hasPkg}
            title="FORGE-007: map fn shapes onto registry capability ontology"
            onClick={() => void runMatch()}
          >
            Match
          </button>
          <button
            type="button"
            className="btn"
            disabled={disabled || !hasPkg}
            title="Generate capability + implementation + Rust stub drafts"
            onClick={() => void runDraft()}
          >
            Draft
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={disabled || !hasPkg}
            title="Draft and write candidate implementations into the local registry (not admitted). Library reloads."
            onClick={() => void runRegisterCandidates()}
          >
            Register candidates
          </button>
          <button
            type="button"
            className="btn"
            disabled={disabled || !hasPkg || !outDir.trim()}
            title="FORGE-008: write path-dep adapter crates; optional cargo check"
            onClick={() => void runCompile()}
          >
            Compile
          </button>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            title="Gate C pilot economics harness (fixture metrics)"
            onClick={() => void runGateC()}
          >
            Gate C
          </button>
        </div>
        {error && <p className="danger forge-error">{error}</p>}
        {registerReport && (
          <p className="ok forge-register-note">
            Candidates: installed <strong>{registerReport.installed.length}</strong> · skipped{' '}
            {registerReport.skipped.length} · {registerReport.package_name}
            {registerReport.installed.length > 0
              ? ' · open Design → Library to see new impls under matched capabilities'
              : ''}
          </p>
        )}
      </div>

      <div className="forge-body">
        <section className="forge-col" aria-label="Packages">
          <h3>
            Packages{' '}
            {inventory
              ? `(${filteredPackages.length}${
                  filteredPackages.length !== inventory.packages.length
                    ? `/${inventory.packages.length}`
                    : ''
                })`
              : ''}
          </h3>
          {!inventory && (
            <p className="muted">
              <strong>1 · Inventory</strong> a workspace path, or search crates.io above and pick a
              hit with <em>local cache</em>.
            </p>
          )}
          {inventory && (
            <>
              <input
                className="search forge-pkg-filter"
                type="search"
                value={pkgFilter}
                placeholder="Filter packages: name, path…"
                onChange={e => setPkgFilter(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <ul className="forge-pkg-list">
                {filteredPackages.map(pkg => (
                  <li key={pkg.path}>
                    <button
                      type="button"
                      className={`forge-pkg${selectedPkg === pkg.path ? ' selected' : ''}`}
                      onClick={() => {
                        setSelectedPkg(pkg.path)
                        setStep(2)
                      }}
                    >
                      <strong>{pkg.name}</strong>
                      <span className="muted"> v{pkg.version}</span>
                      {pkg.is_workspace_root && <span className="chip">workspace</span>}
                      <em>{pkg.path}</em>
                    </button>
                  </li>
                ))}
              </ul>
              {filteredPackages.length === 0 && (
                <p className="muted">No packages match filter.</p>
              )}
            </>
          )}
          {selectedPkg && inventory && (
            <PackageDetail
              pkg={inventory.packages.find(p => p.path === selectedPkg) ?? null}
              onExtract={() => void runExtract(selectedPkg)}
              busy={busy}
              serverOk={serverOk}
            />
          )}
        </section>

        <section className="forge-col forge-candidates" aria-label="API candidates">
          <h3>
            API candidates
            {extract ? ` · ${extract.package_name} (${filteredCandidates.length}/${extract.candidates.length})` : ''}
          </h3>
          {!extract && (
            <p className="muted">
              Select a package and click <strong>Extract public API</strong> (FORGE-004 AST + line fallback).
            </p>
          )}
          {extract && (
            <>
              <div className="forge-cand-filters">
                <input
                  className="search"
                  type="search"
                  placeholder="Filter name / signature…"
                  value={q}
                  onChange={e => setQ(e.target.value)}
                />
                <select value={kindFilter} onChange={e => setKindFilter(e.target.value)}>
                  <option value="all">all kinds</option>
                  {kinds.map(k => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
              </div>
              <p className="muted">
                Status: <code>{extract.status}</code>
                {extract.files_ast != null && (
                  <> · AST=<code>{extract.files_ast}</code> line=<code>{extract.files_line_fallback ?? 0}</code></>
                )}
                {' · '}root <code>{extract.root}</code>
              </p>
              <div className="forge-cand-list">
                {filteredCandidates.map((c, i) => (
                  <article key={`${c.path}:${c.line}:${c.name}:${i}`} className="forge-cand">
                    <header>
                      <span className="chip">{c.kind}</span>
                      {c.extractor && <span className="chip muted-chip">{c.extractor}</span>}
                      <strong>{c.name}</strong>
                      <span className="muted"> L{c.line}</span>
                    </header>
                    <code className="forge-sig">{c.signature}</code>
                    <span className="muted forge-cand-path">
                      {c.path}
                      {c.module_path ? ` · mod ${c.module_path}` : ''}
                    </span>
                    {(c.shape.inputs.length > 0 || c.shape.outputs.length > 0 || c.shape.notes.length > 0) && (
                      <div className="forge-shape">
                        {c.shape.inputs.length > 0 && (
                          <span>in: {c.shape.inputs.join(', ')}</span>
                        )}
                        {c.shape.outputs.length > 0 && (
                          <span>out: {c.shape.outputs.join(', ')}</span>
                        )}
                        {c.shape.notes.map((n, j) => (
                          <span key={j} className="muted">{n}</span>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
                {filteredCandidates.length === 0 && (
                  <p className="muted">No candidates match the filter.</p>
                )}
              </div>
            </>
          )}
        </section>

        <section className="forge-col forge-drafts" aria-label="Adapter drafts and metrics">
          <h3>
            Drafts / compile / Gate C
            {drafts ? ` · drafts ${drafts.drafts.length}` : ''}
          </h3>
          {!drafts && !matches && !compile && !gateC && (
            <p className="muted">
              <strong>Match</strong> → ontology. <strong>Draft</strong> → manifests.
              <strong> Compile</strong> → FORGE-008 path-dep crates (+ optional cargo check).
              <strong> Gate C</strong> → pilot economics on the monorepo fixture set.
            </p>
          )}

          {gateC && (
            <div className={`forge-gatec ${gateC.pilot_go ? 'ok-block' : 'warn-block'}`}>
              <p className={gateC.pilot_go ? 'ok' : 'danger'}>
                Gate C pilot · <strong>go={String(gateC.pilot_go)}</strong>
                {' · '}extract={gateC.extraction_recall.toFixed(2)}
                {' · '}map={gateC.mapping_accuracy.toFixed(2)}
                {' · '}compile={gateC.compile_rate.toFixed(2)}
                {' · '}false_map={gateC.false_semantic_mappings}
              </p>
              <ul className="forge-draft-list">
                {gateC.cases.map((c, i) => (
                  <li key={`${c.package_rel}:${c.fn_name}:${i}`}>
                    <div className="forge-pkg">
                      <strong>{c.fn_name}</strong>
                      <span className={`chip ${c.mapping_correct ? 'chip-ok' : 'chip-bad'}`}>
                        {c.mapping_correct ? 'map ok' : 'map fail'}
                      </span>
                      {c.compile?.compile_ok != null && (
                        <span className={`chip ${c.compile.compile_ok ? 'chip-ok' : 'chip-bad'}`}>
                          {c.compile.compile_ok ? 'check ok' : 'check fail'}
                        </span>
                      )}
                      <em>{c.mapped_capability || c.expected_capability || '—'}</em>
                      <span className="muted">{c.package_rel}</span>
                    </div>
                  </li>
                ))}
              </ul>
              {gateC.notes[0] && <p className="muted forge-note">{gateC.notes[0]}</p>}
            </div>
          )}

          {compile && (
            <div className="forge-compile-summary">
              <p className="ok">
                Compile · rate=<code>{compile.compile_rate.toFixed(2)}</code>
                {' · '}{compile.adapters.length} adapter(s)
                {' · '}<code>{compile.out_root}</code>
              </p>
              <ul className="forge-draft-list">
                {compile.adapters.map(a => (
                  <li key={a.implementation_id || a.crate_name}>
                    <div className="forge-pkg">
                      <strong>{a.crate_name || a.implementation_id}</strong>
                      <span className="chip">{a.status}</span>
                      {a.compile_ok != null && (
                        <span className={`chip ${a.compile_ok ? 'chip-ok' : 'chip-bad'}`}>
                          {a.compile_ok ? 'check ok' : 'check fail'}
                        </span>
                      )}
                      <em>{a.capability_key}</em>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {matches && (
            <div className="forge-match-summary">
              <p className="ok">
                Match · ontology=<code>{matches.ontology_size}</code> · {matches.matches.length} fn(s)
              </p>
              <ul className="forge-draft-list">
                {matches.matches.map((m, i) => (
                  <li key={`${m.candidate_name}:${m.source_line}:${i}`}>
                    <div className="forge-pkg">
                      <strong>{m.candidate_name}</strong>
                      <span className="chip">{m.mapping.kind}</span>
                      <em>{m.mapping.capability_key}</em>
                      <span className="muted"> score={m.mapping.score}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {drafts && (
            <>
              <p className={drafts.drafts.length ? 'ok' : 'muted'}>
                Status: <code>{drafts.status}</code>
                {drafts.notes.find(n => n.startsWith('FORGE-007'))
                  ? ` · ${drafts.notes.find(n => n.startsWith('FORGE-007'))}`
                  : drafts.notes[0]
                    ? ` · ${drafts.notes[0]}`
                    : ''}
              </p>
              <ul className="forge-draft-list">
                {drafts.drafts.map(d => (
                  <li key={d.implementation_id}>
                    <button
                      type="button"
                      className={`forge-pkg${selectedDraft?.implementation_id === d.implementation_id ? ' selected' : ''}`}
                      onClick={() => setSelectedDraft(d)}
                    >
                      <strong>{d.candidate_name}</strong>
                      {d.mapping_kind && <span className="chip">{d.mapping_kind}</span>}
                      <span className="chip">{d.status}</span>
                      <em>{d.capability_id}</em>
                    </button>
                  </li>
                ))}
              </ul>
              {selectedDraft && (
                <div className="forge-draft-detail">
                  <header>
                    <code>{selectedDraft.capability_id}</code>
                    {selectedDraft.mapping_kind && (
                      <span className="chip">{selectedDraft.mapping_kind}</span>
                    )}
                    <button
                      type="button"
                      className="btn"
                      onClick={() => downloadDraft(selectedDraft)}
                    >
                      Download
                    </button>
                  </header>
                  <p className="muted">
                    {selectedDraft.source_path}:{selectedDraft.source_line}
                    {selectedDraft.mapping_score != null
                      ? ` · score=${selectedDraft.mapping_score}`
                      : ''}
                  </p>
                  <code className="forge-sig">{selectedDraft.signature}</code>
                  <details open>
                    <summary>capability.json</summary>
                    <pre className="forge-code">{selectedDraft.capability_json}</pre>
                  </details>
                  <details>
                    <summary>implementation.json</summary>
                    <pre className="forge-code">{selectedDraft.implementation_json}</pre>
                  </details>
                  <details>
                    <summary>adapter_stub.rs</summary>
                    <pre className="forge-code">{selectedDraft.adapter_stub_rs}</pre>
                  </details>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

function PackageDetail({
  pkg,
  onExtract,
  busy,
  serverOk,
}: {
  pkg: PackageInventory | null
  onExtract: () => void
  busy: boolean
  serverOk: boolean | null
}) {
  if (!pkg) return null
  return (
    <div className="forge-pkg-detail">
      <h4>{pkg.name}</h4>
      <p className="muted">{pkg.description || 'No description'}</p>
      <dl className="forge-meta">
        <div><dt>License</dt><dd>{pkg.license || '—'}</dd></div>
        <div><dt>Edition</dt><dd>{pkg.edition || '—'}</dd></div>
        <div><dt>Status</dt><dd>{pkg.status}</dd></div>
        <div><dt>Lib</dt><dd>{pkg.lib_present ? 'yes' : 'no'}</dd></div>
        <div><dt>Bins</dt><dd>{pkg.bins.length ? pkg.bins.join(', ') : '—'}</dd></div>
        <div><dt>Features</dt><dd>{pkg.features.length ? pkg.features.slice(0, 12).join(', ') : '—'}</dd></div>
      </dl>
      {pkg.risk_indicators.length > 0 && (
        <div className="forge-risks">
          <strong>Risk indicators</strong>
          <ul>
            {pkg.risk_indicators.map(r => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {pkg.notes.length > 0 && (
        <ul className="muted">
          {pkg.notes.map(n => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className="forge-deps">
        <strong>Dependencies ({pkg.dependencies.length})</strong>
        <ul>
          {pkg.dependencies.slice(0, 40).map(d => (
            <li key={d.name}><code>{d.name}</code> <span className="muted">{d.source}</span></li>
          ))}
          {pkg.dependencies.length > 40 && (
            <li className="muted">… +{pkg.dependencies.length - 40} more</li>
          )}
        </ul>
      </div>
      <button
        type="button"
        className="btn primary"
        disabled={busy || serverOk !== true}
        onClick={onExtract}
      >
        Extract this package
      </button>
    </div>
  )
}
