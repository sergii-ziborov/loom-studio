import { useCallback, useEffect, useMemo, useState } from 'react'
import type { DragEvent as ReactDragEvent } from 'react'
import {
  registryAdmission,
  registryImplementations,
  registryInspect,
  registrySearch,
  registrySummary,
  type AdmissionReport,
} from '../api/client'
import { firstCompatibleInput, typeKey } from '../model/typesCompat'
import type {
  Capability,
  CapabilityHit,
  ImplementationHit,
  LifecycleStatus,
  RegistrySummary,
  UiPosition,
} from '../types'
import { EvidenceChips } from './EvidenceChips'
import { portTypeLabel } from '../types'

export const WVX_CAP_MIME = 'application/x-wvx-capability'

interface Props {
  onAdd: (capability: Capability, position?: UiPosition) => void
  serverOk: boolean | null
  portTypeFilter?: string | null
  portFilterLabel?: string | null
  onClearPortFilter?: () => void
  /** Switch to Forge to ingest a Cargo path (packages are not Library rows). */
  onOpenForge?: () => void
  /** Bump to force re-fetch of registry catalog (e.g. after Forge register). */
  reloadToken?: number
}

type DetailState = {
  hit: CapabilityHit
  cap: Capability
  impls: ImplementationHit[]
}

type CatalogTab = 'capabilities' | 'implementations'
type SortMode = 'name' | 'impls' | 'kind'

/** Family = parent namespace of capability id (`data.json.parse` → `data.json`). */
export function capabilityFamily(id: string): string {
  const parts = id.split('.').filter(Boolean)
  if (parts.length <= 1) return id || 'other'
  if (parts.length === 2) return parts[0]!
  return parts.slice(0, -1).join('.')
}

function matchScore(hit: CapabilityHit, tokens: string[]): number {
  if (tokens.length === 0) return 0
  const id = hit.id.toLowerCase()
  const key = hit.key.toLowerCase()
  const kind = hit.kind.toLowerCase()
  let score = 0
  for (const t of tokens) {
    if (id === t) score += 0
    else if (id.endsWith(t) || id.split('.').includes(t)) score += 1
    else if (id.includes(t) || key.includes(t)) score += 2
    else if (kind.includes(t)) score += 3
    else score += 10
  }
  return score
}

function portFlowSummary(cap: Capability | undefined): string {
  if (!cap) return ''
  const ins = (cap.inputs ?? []).map(p => portTypeLabel(p.type)).join(', ') || '—'
  const outs = (cap.outputs ?? []).map(p => portTypeLabel(p.type)).join(', ') || '—'
  return `${ins} → ${outs}`
}

function statusRank(s?: LifecycleStatus): number {
  switch (s) {
    case 'admitted':
      return 0
    case 'conformant':
      return 1
    case 'candidate':
      return 2
    case 'inventory_only':
      return 3
    default:
      return 4
  }
}

export function LibraryPanel({
  onAdd,
  serverOk,
  portTypeFilter = null,
  portFilterLabel = null,
  onClearPortFilter,
  onOpenForge,
  reloadToken = 0,
}: Props) {
  const [q, setQ] = useState('')
  const [allHits, setAllHits] = useState<CapabilityHit[]>([])
  const [allImpls, setAllImpls] = useState<ImplementationHit[]>([])
  const [summary, setSummary] = useState<RegistrySummary | null>(null)
  const [admission, setAdmission] = useState<AdmissionReport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState<DetailState | null>(null)
  const [detailBusy, setDetailBusy] = useState(false)
  /** key → full capability (cached inspect) */
  const [capCache, setCapCache] = useState<Record<string, Capability>>({})
  const [tab, setTab] = useState<CatalogTab>('capabilities')
  const [kindFilter, setKindFilter] = useState<string | null>(null)
  const [familyFilter, setFamilyFilter] = useState<string | null>(null)
  const [sortMode, setSortMode] = useState<SortMode>('name')
  const [collapsedFamilies, setCollapsedFamilies] = useState<Record<string, boolean>>({})
  const [copied, setCopied] = useState(false)

  const tokens = useMemo(
    () =>
      q
        .toLowerCase()
        .split(/[\s,|]+/)
        .map(t => t.trim())
        .filter(Boolean),
    [q],
  )

  const loadCatalog = useCallback(async () => {
    if (serverOk !== true) {
      setAllHits([])
      setAllImpls([])
      setError(
        serverOk === false
          ? 'loom-server offline — start: powershell -File ./scripts/dev-server.ps1 (weavatrix-loom)'
          : 'Waiting for loom-server…',
      )
      return
    }
    setBusy(true)
    setError('')
    try {
      const [s, h, a, implRes] = await Promise.all([
        registrySummary(),
        registrySearch(''),
        registryAdmission().catch(() => null),
        registryImplementations().catch(() => null),
      ])
      if (s.data) setSummary(s.data)
      setAllHits(h.data ?? [])
      setAdmission(a?.data ?? null)
      const raw = implRes?.data
      setAllImpls(Array.isArray(raw) ? raw : [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registry unavailable')
      setAllHits([])
      setAllImpls([])
      setAdmission(null)
    } finally {
      setBusy(false)
    }
  }, [serverOk])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog, reloadToken])

  // Prefetch inspect for small registry so search can use ports/types and detail is instant.
  useEffect(() => {
    if (serverOk !== true || allHits.length === 0) return
    let cancelled = false
    void (async () => {
      const next: Record<string, Capability> = {}
      await Promise.all(
        allHits.map(async hit => {
          try {
            const res = await registryInspect(hit.key)
            if (res.ok && res.data) next[hit.key] = res.data as Capability
          } catch {
            /* skip */
          }
        }),
      )
      if (!cancelled) setCapCache(prev => ({ ...prev, ...next }))
    })()
    return () => {
      cancelled = true
    }
  }, [allHits, serverOk])

  const kinds = useMemo(() => {
    const set = new Set(allHits.map(h => h.kind).filter(Boolean))
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [allHits])

  const families = useMemo(() => {
    const set = new Set(allHits.map(h => capabilityFamily(h.id)))
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [allHits])

  const filteredHits = useMemo(() => {
    let list = allHits

    if (kindFilter) {
      list = list.filter(h => h.kind === kindFilter)
    }
    if (familyFilter) {
      list = list.filter(h => capabilityFamily(h.id) === familyFilter)
    }

    if (tokens.length > 0) {
      list = list.filter(hit => {
        const cap = capCache[hit.key]
        const parts = [
          hit.id,
          hit.key,
          hit.kind,
          hit.version,
          capabilityFamily(hit.id),
          ...(cap?.inputs.flatMap(p => [p.id, portTypeLabel(p.type)]) ?? []),
          ...(cap?.outputs.flatMap(p => [p.id, portTypeLabel(p.type)]) ?? []),
          ...(cap?.errors ?? []),
        ]
          .join(' ')
          .toLowerCase()
          .replace(/_/g, '.')
        return tokens.every(t => parts.includes(t) || parts.replace(/\./g, ' ').includes(t))
      })
    }

    if (portTypeFilter) {
      const want = typeKey(portTypeFilter)
      list = list.filter(hit => {
        const cap = capCache[hit.key]
        if (!cap) return true // keep until cache fills
        return cap.inputs.some(p => typeKey(p.type) === want)
      })
    }

    const sorted = [...list]
    sorted.sort((a, b) => {
      if (tokens.length > 0) {
        const d = matchScore(a, tokens) - matchScore(b, tokens)
        if (d !== 0) return d
      }
      if (sortMode === 'impls') {
        const d = (b.implementation_count ?? 0) - (a.implementation_count ?? 0)
        if (d !== 0) return d
      }
      if (sortMode === 'kind') {
        const d = a.kind.localeCompare(b.kind)
        if (d !== 0) return d
      }
      return a.id.localeCompare(b.id)
    })
    return sorted
  }, [allHits, tokens, capCache, portTypeFilter, kindFilter, familyFilter, sortMode])

  const groupedHits = useMemo(() => {
    const map = new Map<string, CapabilityHit[]>()
    for (const hit of filteredHits) {
      const fam = capabilityFamily(hit.id)
      const arr = map.get(fam) ?? []
      arr.push(hit)
      map.set(fam, arr)
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [filteredHits])

  const filteredImpls = useMemo(() => {
    let list = allImpls
    if (kindFilter) {
      // kind is on capability; map via cap id from capability key field
      const capKinds = new Map(allHits.map(h => [h.key, h.kind]))
      // also match by capability id@version from hit
      list = list.filter(imp => {
        const key = imp.capability
        const kind = capKinds.get(key) ?? allHits.find(h => h.id === key.split('@')[0])?.kind
        return kind === kindFilter
      })
    }
    if (familyFilter) {
      list = list.filter(imp => {
        const id = (imp.capability ?? '').split('@')[0] ?? ''
        return capabilityFamily(id) === familyFilter
      })
    }
    if (tokens.length > 0) {
      list = list.filter(imp => {
        const hay = [
          imp.full_id,
          imp.capability,
          imp.package,
          imp.source_kind,
          imp.status,
          imp.adapter,
          imp.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return tokens.every(t => hay.includes(t))
      })
    }
    return [...list].sort((a, b) => {
      const sr = statusRank(a.status) - statusRank(b.status)
      if (sr !== 0) return sr
      return a.full_id.localeCompare(b.full_id)
    })
  }, [allImpls, allHits, kindFilter, familyFilter, tokens])

  const openDetail = async (hit: CapabilityHit) => {
    if (detail?.hit.key === hit.key) {
      setDetail(null)
      setError('')
      return
    }
    setDetailBusy(true)
    setError('')
    setTab('capabilities')
    try {
      let cap = capCache[hit.key]
      if (!cap) {
        const res = await registryInspect(hit.key)
        if (!res.ok || !res.data) {
          throw new Error(res.diagnostics?.join('; ') || `inspect failed for ${hit.key}`)
        }
        const doc = res.data as Capability
        if (!doc.id || !Array.isArray(doc.inputs) || !Array.isArray(doc.outputs)) {
          throw new Error(`unexpected capability payload for ${hit.key}`)
        }
        cap = doc
        setCapCache(prev => ({ ...prev, [hit.key]: cap! }))
      }
      let impls: ImplementationHit[] = []
      try {
        const ir = await registryImplementations(hit.key)
        const raw = ir.data
        impls = Array.isArray(raw) ? raw : []
      } catch {
        impls = []
      }
      impls = [...impls].sort(
        (a, b) => statusRank(a.status) - statusRank(b.status) || a.full_id.localeCompare(b.full_id),
      )
      setDetail({ hit, cap, impls })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Inspect failed')
      setDetail(null)
    } finally {
      setDetailBusy(false)
    }
  }

  const openDetailForCapabilityKey = async (capabilityKey: string) => {
    const hit =
      allHits.find(h => h.key === capabilityKey) ||
      allHits.find(h => h.id === capabilityKey.split('@')[0])
    if (hit) {
      await openDetail(hit)
      return
    }
    // Synthesize a minimal hit if not in list.
    const [id, version = '1'] = capabilityKey.split('@')
    await openDetail({
      key: capabilityKey,
      id: id || capabilityKey,
      version,
      kind: '?',
      implementation_count: 0,
    })
  }

  const addCap = (cap: Capability, position?: UiPosition) => {
    onAdd(cap, position)
    setDetail(null)
  }

  const startDragCap = (e: ReactDragEvent, cap: Capability, key: string) => {
    e.stopPropagation()
    e.dataTransfer.setData(WVX_CAP_MIME, JSON.stringify(cap))
    e.dataTransfer.setData('text/plain', key)
    e.dataTransfer.effectAllowed = 'copy'
  }

  const copyKey = async (key: string) => {
    try {
      await navigator.clipboard.writeText(key)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      /* ignore */
    }
  }

  const showTyped = !!portTypeFilter
  const clearFilters = () => {
    setKindFilter(null)
    setFamilyFilter(null)
    setQ('')
    onClearPortFilter?.()
  }

  const toggleFamily = (fam: string) => {
    setCollapsedFamilies(prev => ({ ...prev, [fam]: !prev[fam] }))
  }

  // Exclusive views: list OR detail — never overlay.
  if (detail) {
    const byStatus = detail.impls.reduce<Record<string, number>>((acc, imp) => {
      const s = imp.status || 'unknown'
      acc[s] = (acc[s] ?? 0) + 1
      return acc
    }, {})
    const fam = capabilityFamily(detail.cap.id)

    return (
      <aside className="panel library-panel" aria-label={`Capability ${detail.hit.id}`}>
        <div className="panel-head">
          <button
            type="button"
            className="btn lib-back"
            onClick={() => setDetail(null)}
            title="Back to capability list"
          >
            ← List
          </button>
          <span className="panel-head-sub">capability</span>
        </div>
        <div className="panel-body lib-detail-page">
          <div className="lib-detail-hero">
            <div className="lib-detail-badges">
              <span className="lib-chip lib-chip-kind">{detail.cap.kind}</span>
              <span className="lib-chip">family · {fam}</span>
              <span className="lib-chip">v{detail.cap.version}</span>
            </div>
            <strong className="lib-detail-name">{detail.cap.id}</strong>
            <code className="lib-detail-key">{detail.hit.key}</code>
            <p className="lib-detail-flow muted" title="Port type flow">
              {portFlowSummary(detail.cap)}
            </p>
          </div>

          <div className="lib-detail-actions lib-detail-actions-top">
            <button type="button" className="btn primary" onClick={() => addCap(detail.cap)}>
              Add to canvas
            </button>
            <button
              type="button"
              className="btn"
              draggable
              onDragStart={e => startDragCap(e, detail.cap, detail.hit.key)}
              title="Drag onto the canvas or an edge"
            >
              Drag
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void copyKey(detail.hit.key)}
              title="Copy capability key"
            >
              {copied ? 'Copied' : 'Copy key'}
            </button>
            {onOpenForge && (
              <button type="button" className="btn" onClick={onOpenForge} title="Draft more impls">
                Forge
              </button>
            )}
          </div>

          <section className="lib-section">
            <h4 className="lib-section-title">Ports</h4>
            <div className="lib-ports">
              <div>
                <span className="muted lib-port-label">Inputs</span>
                <ul>
                  {(detail.cap.inputs ?? []).length === 0 && <li className="muted">—</li>}
                  {(detail.cap.inputs ?? []).map(p => (
                    <li key={`in-${p.id}`}>
                      <code>{p.id}</code>
                      <span className="muted"> : {portTypeLabel(p.type)}</span>
                      {p.required === false ? <span className="muted"> (opt)</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <span className="muted lib-port-label">Outputs</span>
                <ul>
                  {(detail.cap.outputs ?? []).length === 0 && <li className="muted">—</li>}
                  {(detail.cap.outputs ?? []).map(p => (
                    <li key={`out-${p.id}`}>
                      <code>{p.id}</code>
                      <span className="muted"> : {portTypeLabel(p.type)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {(detail.cap.errors?.length ?? 0) > 0 && (
            <section className="lib-section">
              <h4 className="lib-section-title">Error codes</h4>
              <p className="muted lib-errors-wrap" title={detail.cap.errors!.join(', ')}>
                {detail.cap.errors!.join(', ')}
              </p>
            </section>
          )}

          {(detail.cap.effects?.length ?? 0) > 0 && (
            <section className="lib-section">
              <h4 className="lib-section-title">Effects</h4>
              <p className="muted lib-errors-wrap">{detail.cap.effects!.join(', ')}</p>
            </section>
          )}

          <section className="lib-section">
            <h4 className="lib-section-title">
              Implementations ({detail.impls.length})
            </h4>
            {Object.keys(byStatus).length > 0 && (
              <div className="lib-status-row">
                {Object.entries(byStatus).map(([s, n]) => (
                  <span key={s} className="lib-chip">
                    {s} · {n}
                  </span>
                ))}
              </div>
            )}
            <p className="muted lib-impls-sub">
              Lifecycle is not readiness % · multi-fact evidence per impl · hover for notes
            </p>
            <ul className="lib-impls">
              {detail.impls.length === 0 && (
                <li className="muted">
                  None yet — draft in Forge, then admit via CLI.
                  {onOpenForge && (
                    <>
                      {' '}
                      <button type="button" className="btn lib-inline-btn" onClick={onOpenForge}>
                        Open Forge
                      </button>
                    </>
                  )}
                </li>
              )}
              {detail.impls.map(imp => (
                <li key={imp.full_id} className="lib-impl-row" title={imp.notes ?? undefined}>
                  <div className="lib-impl-id" title={imp.full_id}>
                    <code>{imp.full_id}</code>
                  </div>
                  <div className="lib-impl-meta muted">
                    {imp.package}
                    {imp.source_kind ? ` · ${imp.source_kind}` : ''}
                    {imp.adapter ? ` · ${imp.adapter}` : ''}
                  </div>
                  <EvidenceChips
                    status={imp.status}
                    evidence={imp.evidence}
                    notes={null}
                    compact
                  />
                </li>
              ))}
            </ul>
          </section>
        </div>
      </aside>
    )
  }

  return (
    <aside className="panel library-panel" aria-label="Capability library">
      <div className="panel-head">
        <span>Library</span>
        <span className="panel-head-sub">registry</span>
      </div>
      <div className="panel-body">
        <div className="lib-scope lib-scope-compact" role="note">
          <span>
            <strong>Registry</strong>
            <span className="muted"> — capabilities, not crates</span>
          </span>
          {onOpenForge && (
            <button type="button" className="btn lib-forge-link" onClick={onOpenForge}>
              Forge
            </button>
          )}
        </div>

        <div className="lib-tabs" role="tablist" aria-label="Library catalog">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'capabilities'}
            className={`lib-tab${tab === 'capabilities' ? ' active' : ''}`}
            onClick={() => setTab('capabilities')}
          >
            Capabilities
            {summary ? ` · ${summary.capabilities}` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'implementations'}
            className={`lib-tab${tab === 'implementations' ? ' active' : ''}`}
            onClick={() => setTab('implementations')}
          >
            Implementations
            {summary ? ` · ${summary.implementations}` : allImpls.length ? ` · ${allImpls.length}` : ''}
          </button>
        </div>

        {showTyped && (
          <div className="port-filter-banner" role="status">
            <strong>From port</strong>
            <span>
              Need input type <code>{typeKey(portTypeFilter)}</code>
              {portFilterLabel ? ` · ${portFilterLabel}` : ''}
            </span>
            {onClearPortFilter && (
              <button type="button" className="btn" onClick={onClearPortFilter}>
                Clear type filter
              </button>
            )}
          </div>
        )}

        <input
          className="search"
          type="search"
          placeholder={
            tab === 'capabilities'
              ? 'Search caps: json, parse, bytes, transform…'
              : 'Search impls: serde, candidate, package…'
          }
          value={q}
          onChange={e => setQ(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          title="Token AND search over Registry"
        />

        <div className="lib-filters" aria-label="Catalog filters">
          <div className="lib-filter-row">
            <span className="lib-filter-label">Kind</span>
            <div className="lib-chip-row">
              <button
                type="button"
                className={`lib-chip lib-chip-btn${!kindFilter ? ' active' : ''}`}
                onClick={() => setKindFilter(null)}
              >
                all
              </button>
              {kinds.map(k => (
                <button
                  key={k}
                  type="button"
                  className={`lib-chip lib-chip-btn${kindFilter === k ? ' active' : ''}`}
                  onClick={() => setKindFilter(kindFilter === k ? null : k)}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
          {families.length > 1 && (
            <div className="lib-filter-row">
              <span className="lib-filter-label">Family</span>
              <div className="lib-chip-row">
                <button
                  type="button"
                  className={`lib-chip lib-chip-btn${!familyFilter ? ' active' : ''}`}
                  onClick={() => setFamilyFilter(null)}
                >
                  all
                </button>
                {families.map(f => (
                  <button
                    key={f}
                    type="button"
                    className={`lib-chip lib-chip-btn${familyFilter === f ? ' active' : ''}`}
                    onClick={() => setFamilyFilter(familyFilter === f ? null : f)}
                    title={f}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
          )}
          {tab === 'capabilities' && (
            <div className="lib-filter-row lib-filter-row-inline">
              <span className="lib-filter-label">Sort</span>
              <select
                className="lib-sort"
                value={sortMode}
                onChange={e => setSortMode(e.target.value as SortMode)}
                aria-label="Sort capabilities"
              >
                <option value="name">Name</option>
                <option value="impls">Impl count</option>
                <option value="kind">Kind</option>
              </select>
              {(kindFilter || familyFilter || tokens.length > 0 || showTyped) && (
                <button type="button" className="btn lib-clear-filters" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>

        {summary && (
          <p className="muted lib-stats">
            {tab === 'capabilities'
              ? `${filteredHits.length} of ${summary.capabilities} caps`
              : `${filteredImpls.length} of ${summary.implementations || allImpls.length} impls`}
            {admission
              ? admission.ok
                ? ' · evidence ok'
                : ` · ${admission.overclaims} overclaim`
              : ''}
          </p>
        )}
        <p className="muted lib-hint">
          {tab === 'capabilities'
            ? 'Click open · double-click add · ⋮⋮ drag · grouped by family'
            : 'Click impl → open its capability · lifecycle ≠ readiness %'}
          {showTyped ? ' · port filter on' : ''}
        </p>

        {busy && <p className="muted">Loading…</p>}
        {error && <p className="danger">{error}</p>}
        {detailBusy && <p className="muted">Loading details…</p>}

        {tab === 'capabilities' && (
          <div className="cap-list">
            {groupedHits.map(([fam, hits]) => {
              const collapsed = !!collapsedFamilies[fam]
              return (
                <section key={fam} className="lib-family" aria-label={`Family ${fam}`}>
                  <button
                    type="button"
                    className="lib-family-head"
                    onClick={() => toggleFamily(fam)}
                    aria-expanded={!collapsed}
                  >
                    <span className="lib-family-chevron">{collapsed ? '▸' : '▾'}</span>
                    <strong>{fam}</strong>
                    <span className="muted">{hits.length}</span>
                  </button>
                  {!collapsed &&
                    hits.map(hit => {
                      const cap = capCache[hit.key]
                      const pin =
                        showTyped && cap && portTypeFilter
                          ? firstCompatibleInput(cap, portTypeFilter)
                          : undefined
                      const flow = portFlowSummary(cap)
                      return (
                        <div
                          key={hit.key}
                          className="cap-card"
                          role="button"
                          tabIndex={0}
                          onClick={() => void openDetail(hit)}
                          onDoubleClick={e => {
                            e.preventDefault()
                            e.stopPropagation()
                            if (cap) addCap(cap)
                            else void openDetail(hit)
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              void openDetail(hit)
                            }
                          }}
                        >
                          <div className="cap-card-main">
                            <strong title={hit.id}>{hit.id}</strong>
                            <span title={hit.key}>
                              <span className="lib-card-kind">{hit.kind}</span>
                              <span className="muted"> · v{hit.version}</span>
                            </span>
                            {flow ? (
                              <em className="lib-card-flow" title={flow}>
                                {flow}
                              </em>
                            ) : (
                              <em className="muted">…</em>
                            )}
                            <em>
                              {hit.implementation_count} impl(s)
                              {pin ? ` · needs ${pin.id}` : ''}
                            </em>
                          </div>
                          {cap && (
                            <button
                              type="button"
                              className="cap-drag"
                              draggable
                              title="Drag onto canvas or edge"
                              aria-label={`Drag ${hit.id}`}
                              onClick={e => e.stopPropagation()}
                              onDragStart={e => startDragCap(e, cap, hit.key)}
                            >
                              ⋮⋮
                            </button>
                          )}
                        </div>
                      )
                    })}
                </section>
              )
            })}
          </div>
        )}

        {tab === 'implementations' && (
          <div className="cap-list">
            {filteredImpls.map(imp => (
              <div
                key={imp.full_id}
                className="cap-card lib-impl-card"
                role="button"
                tabIndex={0}
                title={imp.notes ?? imp.full_id}
                onClick={() => void openDetailForCapabilityKey(imp.capability)}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    void openDetailForCapabilityKey(imp.capability)
                  }
                }}
              >
                <div className="cap-card-main">
                  <strong title={imp.full_id}>{imp.full_id}</strong>
                  <span className="muted">
                    {imp.capability}
                    {imp.package ? ` · ${imp.package}` : ''}
                  </span>
                  <em>
                    {imp.source_kind || 'source?'}
                    {imp.adapter ? ` · ${imp.adapter}` : ''}
                  </em>
                  <div className="lib-impl-card-evidence">
                    <EvidenceChips
                      status={imp.status}
                      evidence={imp.evidence}
                      notes={null}
                      compact
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {!busy && tab === 'capabilities' && filteredHits.length === 0 && !error && (
          <p className="muted">
            {showTyped
              ? 'No capabilities accept this type.'
              : 'No matches — clear filters or open Forge to ingest packages.'}
          </p>
        )}
        {!busy && tab === 'implementations' && filteredImpls.length === 0 && !error && (
          <p className="muted">No implementations match — try fewer tokens or clear filters.</p>
        )}
      </div>
    </aside>
  )
}
