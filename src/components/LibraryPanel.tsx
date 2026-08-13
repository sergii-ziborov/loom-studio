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
  }, [loadCatalog])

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
    setDetailBusy(true)
    setError('')
    try {
      let cap = capCache[hit.key]
      if (!cap) {
        const res = await registryInspect(hit.key)
        if (!res.ok || !res.data) throw new Error(res.diagnostics?.join('; ') || 'inspect failed')
        cap = res.data as Capability
        setCapCache(prev => ({ ...prev, [hit.key]: cap! }))
      }
      let impls: ImplementationHit[] = []
      try {
        const ir = await registryImplementations(hit.key)
        impls = ir.data ?? []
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

  const onDragStart = (e: ReactDragEvent, hit: CapabilityHit) => {
    const cap = capCache[hit.key]
    if (!cap) {
      e.preventDefault()
      void openDetail(hit)
      return
    }
    e.dataTransfer.setData(WVX_CAP_MIME, JSON.stringify(cap))
    e.dataTransfer.setData('text/plain', hit.key)
    e.dataTransfer.effectAllowed = 'copy'
  }

  const showTyped = !!portTypeFilter

  return (
    <aside className="panel library-panel" aria-label="Capability library">
      <div className="panel-head">
        <span>Library</span>
        <span className="panel-head-sub">capabilities</span>
      </div>
      <div className="panel-body">
        <div className="lib-scope" role="note">
          <strong>Capability Registry</strong>
          <span className="muted">
            Semantic catalog — not Cargo crates. To ingest a package or workspace, use{' '}
            <strong>Forge</strong>.
          </span>
          {onOpenForge && (
            <button type="button" className="btn lib-forge-link" onClick={onOpenForge}>
              Open Forge →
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
          placeholder="Search capabilities: json, bytes, parse, io…"
          value={q}
          onChange={e => setQ(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          title="Filters Registry capabilities by id, key, kind, and port types"
        />
        {summary && (
          <p className="muted lib-stats">
            {summary.capabilities} capabilities · {summary.implementations} implementations
            {filteredHits.length !== allHits.length ? ` · showing ${filteredHits.length}` : ''}
          </p>
        )}
        {admission && (
          <p
            className={admission.ok ? 'ok' : 'danger'}
            title="Lifecycle label vs multi-fact evidence (ADR-0008). Not production Gate E."
          >
            Evidence check: {admission.checked} ·{' '}
            {admission.ok ? 'no overclaims' : `${admission.overclaims} overclaim(s)`}
            {admission.underclaims > 0 ? ` · ${admission.underclaims} underclaim` : ''}
          </p>
        )}
        <p className="muted lib-hint">
          Click for contract + impls · drag to canvas or onto an edge
          {showTyped ? ' · filtered by port type' : ''}
        </p>

        {busy && <p className="muted">Loading…</p>}
        {error && <p className="danger">{error}</p>}
        {detailBusy && <p className="muted">Loading details…</p>}

        <div className="cap-list">
          {filteredHits.map(hit => {
            const active = detail?.hit.key === hit.key
            const cap = capCache[hit.key]
            const pin = showTyped && cap && portTypeFilter
              ? firstCompatibleInput(cap, portTypeFilter)
              : undefined
            return (
              <div
                key={hit.key}
                className={`cap-card${active ? ' selected' : ''}`}
                role="button"
                tabIndex={0}
                draggable={!!cap}
                onDragStart={e => onDragStart(e, hit)}
                onClick={() => void openDetail(hit)}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    void openDetail(hit)
                  }
                }}
              >
                <strong>{hit.id}</strong>
                <span>{hit.key} · {hit.kind}</span>
                <em>
                  {hit.implementation_count} impl(s)
                  {pin ? ` · in ${pin.id}:${typeKey(pin.type)}` : ''}
                  {!cap ? ' · …' : ''}
                </em>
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

      {detail && (
        <div className="lib-detail" role="dialog" aria-label={`Capability ${detail.hit.id}`}>
          <div className="lib-detail-head">
            <div>
              <strong>{detail.cap.id}</strong>
              <span className="muted"> @{detail.cap.version} · {detail.cap.kind}</span>
            </div>
            <button type="button" className="btn" onClick={() => setDetail(null)} aria-label="Close">
              ×
            </button>
          </div>
          <div className="lib-detail-body">
            <p className="muted" style={{ margin: '0 0 8px' }}>
              <code>{detail.hit.key}</code>
            </p>

            <div className="lib-ports">
              <div>
                <span className="muted">Inputs</span>
                <ul>
                  {detail.cap.inputs.length === 0 && <li className="muted">—</li>}
                  {detail.cap.inputs.map(p => (
                    <li key={`in-${p.id}`}>
                      <code>{p.id}</code>
                      <span className="muted"> : {portTypeLabel(p.type)}</span>
                      {p.required === false ? <span className="muted"> (opt)</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <span className="muted">Outputs</span>
                <ul>
                  {detail.cap.outputs.length === 0 && <li className="muted">—</li>}
                  {detail.cap.outputs.map(p => (
                    <li key={`out-${p.id}`}>
                      <code>{p.id}</code>
                      <span className="muted"> : {portTypeLabel(p.type)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {detail.cap.errors && detail.cap.errors.length > 0 && (
              <p className="muted" style={{ marginTop: 8 }}>
                Errors: {detail.cap.errors.join(', ')}
              </p>
            )}

            <span className="muted" style={{ display: 'block', marginTop: 10 }}>
              Implementations
              <span className="muted" style={{ fontWeight: 400 }}>
                {' '}
                · swappable backends · lifecycle + evidence (no readiness %)
              </span>
            </span>
            <ul className="lib-impls">
              {detail.impls.length === 0 && (
                <li className="muted">
                  None in registry yet — draft from a crate in Forge, then admit via CLI/policy.
                </li>
              )}
              {detail.impls.map(imp => (
                <li key={imp.full_id} className="lib-impl-row">
                  <div>
                    <code>{imp.full_id}</code>
                    <span className="muted"> · {imp.source_kind} · {imp.package}</span>
                  </div>
                  <EvidenceChips
                    status={imp.status}
                    evidence={imp.evidence}
                    notes={imp.notes}
                  />
                </li>
              ))}
            </ul>

            <div className="lib-detail-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => addCap(detail.cap)}
              >
                Add to canvas
              </button>
              <button
                type="button"
                className="btn"
                draggable
                onDragStart={e => {
                  e.dataTransfer.setData(WVX_CAP_MIME, JSON.stringify(detail.cap))
                  e.dataTransfer.setData('text/plain', detail.hit.key)
                  e.dataTransfer.effectAllowed = 'copy'
                }}
                title="Drag onto the canvas"
              >
                Drag to place
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}
