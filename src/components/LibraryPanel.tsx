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
  const [summary, setSummary] = useState<RegistrySummary | null>(null)
  const [admission, setAdmission] = useState<AdmissionReport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState<DetailState | null>(null)
  const [detailBusy, setDetailBusy] = useState(false)
  /** key → full capability (cached inspect) */
  const [capCache, setCapCache] = useState<Record<string, Capability>>({})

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
      setError(serverOk === false
        ? 'loom-server offline — start: powershell -File ./scripts/dev-server.ps1 (weavatrix-loom)'
        : 'Waiting for loom-server…')
      return
    }
    setBusy(true)
    setError('')
    try {
      // Empty query returns full catalog (server token search).
      const [s, h, a] = await Promise.all([
        registrySummary(),
        registrySearch(''),
        registryAdmission().catch(() => null),
      ])
      if (s.data) setSummary(s.data)
      setAllHits(h.data ?? [])
      setAdmission(a?.data ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registry unavailable')
      setAllHits([])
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

  const filteredHits = useMemo(() => {
    let list = allHits

    if (tokens.length > 0) {
      list = list.filter(hit => {
        const cap = capCache[hit.key]
        const parts = [
          hit.id,
          hit.key,
          hit.kind,
          hit.version,
          ...(cap?.inputs.flatMap(p => [p.id, portTypeLabel(p.type)]) ?? []),
          ...(cap?.outputs.flatMap(p => [p.id, portTypeLabel(p.type)]) ?? []),
          ...(cap?.errors ?? []),
        ]
          .join(' ')
          .toLowerCase()
          .replace(/_/g, '.')
        return tokens.every(t => parts.includes(t) || parts.replace(/\./g, ' ').includes(t))
      })
      list = [...list].sort((a, b) => matchScore(a, tokens) - matchScore(b, tokens) || a.id.localeCompare(b.id))
    } else {
      list = [...list].sort((a, b) => a.id.localeCompare(b.id))
    }

    if (portTypeFilter) {
      const want = typeKey(portTypeFilter)
      list = list.filter(hit => {
        const cap = capCache[hit.key]
        if (!cap) return true // keep until cache fills
        return cap.inputs.some(p => typeKey(p.type) === want)
      })
    }

    return list
  }, [allHits, tokens, capCache, portTypeFilter])

  const openDetail = async (hit: CapabilityHit) => {
    // Toggle close if the same card is clicked again.
    if (detail?.hit.key === hit.key) {
      setDetail(null)
      setError('')
      return
    }
    setDetailBusy(true)
    setError('')
    try {
      let cap = capCache[hit.key]
      if (!cap) {
        const res = await registryInspect(hit.key)
        if (!res.ok || !res.data) {
          throw new Error(res.diagnostics?.join('; ') || `inspect failed for ${hit.key}`)
        }
        // API returns the capability document under `data`.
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
      setDetail({ hit, cap, impls })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Inspect failed')
      setDetail(null)
    } finally {
      setDetailBusy(false)
    }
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

  const showTyped = !!portTypeFilter

  // Exclusive views: list OR detail — never overlay (overlay caused the "каша" on click).
  if (detail) {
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
            <strong className="lib-detail-name">{detail.cap.id}</strong>
            <span className="muted">
              v{detail.cap.version} · {detail.cap.kind}
            </span>
            <code className="lib-detail-key">{detail.hit.key}</code>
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

          <section className="lib-section">
            <h4 className="lib-section-title">
              Implementations ({detail.impls.length})
            </h4>
            <p className="muted lib-impls-sub">Hover a row for notes · lifecycle is not a readiness %</p>
            <ul className="lib-impls">
              {detail.impls.length === 0 && (
                <li className="muted">None yet — draft in Forge, then admit via CLI.</li>
              )}
              {detail.impls.map(imp => (
                <li key={imp.full_id} className="lib-impl-row" title={imp.notes ?? undefined}>
                  <div className="lib-impl-id" title={imp.full_id}>
                    <code>{imp.full_id}</code>
                  </div>
                  <div className="lib-impl-meta muted">
                    {imp.package}
                    {imp.source_kind ? ` · ${imp.source_kind}` : ''}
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
        <span className="panel-head-sub">capabilities</span>
      </div>
      <div className="panel-body">
        <div className="lib-scope lib-scope-compact" role="note">
          <span>
            <strong>Registry</strong>
            <span className="muted"> — not crates</span>
          </span>
          {onOpenForge && (
            <button type="button" className="btn lib-forge-link" onClick={onOpenForge}>
              Forge
            </button>
          )}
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
                Clear filter
              </button>
            )}
          </div>
        )}

        <input
          className="search"
          type="search"
          placeholder="Search: json, parse, bytes…"
          value={q}
          onChange={e => setQ(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          title="Filters Registry capabilities by id, key, kind, and port types"
        />
        {summary && (
          <p className="muted lib-stats">
            {summary.capabilities} caps · {summary.implementations} impls
            {filteredHits.length !== allHits.length ? ` · ${filteredHits.length} shown` : ''}
            {admission
              ? admission.ok
                ? ' · evidence ok'
                : ` · ${admission.overclaims} overclaim`
              : ''}
          </p>
        )}
        <p className="muted lib-hint">
          Click open · double-click add · ⋮⋮ drag
          {showTyped ? ' · port filter on' : ''}
        </p>

        {busy && <p className="muted">Loading…</p>}
        {error && <p className="danger">{error}</p>}
        {detailBusy && <p className="muted">Loading details…</p>}

        <div className="cap-list">
          {filteredHits.map(hit => {
            const cap = capCache[hit.key]
            const pin =
              showTyped && cap && portTypeFilter
                ? firstCompatibleInput(cap, portTypeFilter)
                : undefined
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
                    {hit.kind} · v{hit.version}
                  </span>
                  <em>
                    {hit.implementation_count} impl(s)
                    {pin ? ` · needs ${pin.id}` : ''}
                    {!cap ? ' · …' : ''}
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
        </div>

        {!busy && filteredHits.length === 0 && !error && (
          <p className="muted">
            {showTyped ? 'No capabilities accept this type.' : 'No matches — try fewer tokens.'}
          </p>
        )}
      </div>
    </aside>
  )
}
