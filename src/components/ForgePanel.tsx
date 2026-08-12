import { useEffect, useMemo, useState } from 'react'
import {
  forgeDraft,
  forgeExtract,
  forgeInventory,
  forgeMatch,
  type AdapterDraft,
  type ApiCandidate,
  type DraftReport,
  type ExtractReport,
  type InventoryReport,
  type MatchReport,
  type PackageInventory,
} from '../api/client'

const PATH_KEY = 'loom-studio.forge.path'

interface Props {
  serverOk: boolean | null
  onStatus: (msg: string) => void
}

export function ForgePanel({ serverOk, onStatus }: Props) {
  const [path, setPath] = useState(() => {
    try {
      return localStorage.getItem(PATH_KEY) ?? ''
    } catch {
      return ''
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [inventory, setInventory] = useState<InventoryReport | null>(null)
  const [extract, setExtract] = useState<ExtractReport | null>(null)
  const [drafts, setDrafts] = useState<DraftReport | null>(null)
  const [matches, setMatches] = useState<MatchReport | null>(null)
  const [selectedDraft, setSelectedDraft] = useState<AdapterDraft | null>(null)
  const [nameFilter, setNameFilter] = useState('')
  const [selectedPkg, setSelectedPkg] = useState<string | null>(null)
  const [kindFilter, setKindFilter] = useState<string>('all')
  const [q, setQ] = useState('')

  useEffect(() => {
    try {
      if (path.trim()) localStorage.setItem(PATH_KEY, path.trim())
    } catch { /* ignore */ }
  }, [path])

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
    setSelectedDraft(null)
    try {
      const res = await forgeInventory(p)
      if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'inventory failed')
      setInventory(res.data)
      setSelectedPkg(res.data.packages[0]?.path ?? null)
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
      setSelectedDraft(null)
      onStatus(`Forge extract: ${res.data.candidates.length} candidate(s) in ${res.data.package_name}`)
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
    const p = (selectedPkg ?? path).trim()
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

  const runDraft = async () => {
    if (serverOk !== true) {
      setError('loom-server offline')
      return
    }
    const p = (selectedPkg ?? path).trim()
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
      const hay = `${c.name} ${c.kind} ${c.signature} ${c.path}`.toLowerCase()
      return tokens.every(t => hay.includes(t))
    })
  }, [extract, kindFilter, q])

  const kinds = useMemo(() => {
    if (!extract) return [] as string[]
    return [...new Set(extract.candidates.map(c => c.kind))].sort()
  }, [extract])

  return (
    <div className="forge-panel" aria-label="Loom Forge">
      <div className="forge-toolbar">
        <div className="forge-intro">
          <strong>Forge</strong>
          <span className="muted">
            Static inventory → extract → <strong>capability match</strong> → adapter draft
            (no build.rs, no network). Path is on the <em>loom-server host</em>.
            Drafts are <code>inventory_only</code>; mapping never admits.
          </span>
        </div>
        <label className="forge-path">
          <span className="muted">Path</span>
          <input
            type="text"
            value={path}
            placeholder="C:\path\to\crate-or-workspace"
            onChange={e => setPath(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void runInventory()
            }}
            disabled={busy || serverOk !== true}
          />
        </label>
        <label className="forge-path">
          <span className="muted">Draft name filter</span>
          <input
            type="text"
            value={nameFilter}
            placeholder="optional fn name substring"
            onChange={e => setNameFilter(e.target.value)}
            disabled={busy || serverOk !== true}
          />
        </label>
        <div className="forge-actions">
          <button
            type="button"
            className="btn primary"
            disabled={busy || serverOk !== true}
            onClick={() => void runInventory()}
          >
            Inventory
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || serverOk !== true || !(selectedPkg || path.trim())}
            onClick={() => void runExtract()}
          >
            Extract public API
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || serverOk !== true || !(selectedPkg || path.trim())}
            title="FORGE-007: map fn shapes onto registry capability ontology"
            onClick={() => void runMatch()}
          >
            Match capabilities
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || serverOk !== true || !(selectedPkg || path.trim())}
            title="Generate capability + implementation + Rust stub drafts (inventory_only; uses ontology match)"
            onClick={() => void runDraft()}
          >
            Draft adapters
          </button>
        </div>
        {error && <p className="danger forge-error">{error}</p>}
      </div>

      <div className="forge-body">
        <section className="forge-col" aria-label="Packages">
          <h3>Packages {inventory ? `(${inventory.packages.length})` : ''}</h3>
          {!inventory && (
            <p className="muted">
              Run <strong>Inventory</strong> on a Cargo workspace or crate. Example: the weavatrix-loom repo root.
            </p>
          )}
          {inventory && (
            <ul className="forge-pkg-list">
              {inventory.packages.map(pkg => (
                <li key={pkg.path}>
                  <button
                    type="button"
                    className={`forge-pkg${selectedPkg === pkg.path ? ' selected' : ''}`}
                    onClick={() => setSelectedPkg(pkg.path)}
                  >
                    <strong>{pkg.name}</strong>
                    <span className="muted"> v{pkg.version}</span>
                    {pkg.is_workspace_root && <span className="chip">workspace</span>}
                    <em>{pkg.path}</em>
                  </button>
                </li>
              ))}
            </ul>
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
              Select a package and click <strong>Extract public API</strong> (reads <code>src/</code> only).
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
                Status: <code>{extract.status}</code> · root <code>{extract.root}</code>
              </p>
              <div className="forge-cand-list">
                {filteredCandidates.map((c, i) => (
                  <article key={`${c.path}:${c.line}:${c.name}:${i}`} className="forge-cand">
                    <header>
                      <span className="chip">{c.kind}</span>
                      <strong>{c.name}</strong>
                      <span className="muted"> L{c.line}</span>
                    </header>
                    <code className="forge-sig">{c.signature}</code>
                    <span className="muted forge-cand-path">{c.path}</span>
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

        <section className="forge-col forge-drafts" aria-label="Adapter drafts">
          <h3>
            Adapter drafts
            {drafts ? ` · ${drafts.package_name} (${drafts.drafts.length})` : ''}
          </h3>
          {!drafts && !matches && (
            <p className="muted">
              <strong>Match capabilities</strong> maps fn shapes to the registry ontology
              (FORGE-007). <strong>Draft adapters</strong> reuses existing contracts when shape matches;
              otherwise proposes a new capability. Status is always <code>inventory_only</code>.
            </p>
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
