import { useEffect, useState } from 'react'
import { registrySearch, registrySummary } from '../api/client'
import type { Capability, CapabilityHit, RegistrySummary } from '../types'

interface Props {
  onAdd: (capability: Capability) => void
  /** When false, do not hit the API (avoids 502 spam while loom-server is down). */
  serverOk: boolean | null
}

export function LibraryPanel({ onAdd, serverOk }: Props) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<CapabilityHit[]>([])
  const [summary, setSummary] = useState<RegistrySummary | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async (query: string) => {
    if (serverOk !== true) {
      setHits([])
      setError(serverOk === false
        ? 'loom-server offline — start: cargo run -p loom-server'
        : 'Waiting for loom-server…')
      return
    }
    setBusy(true)
    setError('')
    try {
      const [s, h] = await Promise.all([registrySummary(), registrySearch(query)])
      if (s.data) setSummary(s.data)
      setHits(h.data ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Registry unavailable')
      setHits([])
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void load(q)
  }, [serverOk])

  useEffect(() => {
    if (serverOk !== true) return
    const t = window.setTimeout(() => void load(q), 200)
    return () => window.clearTimeout(t)
  }, [q, serverOk])

  const addHit = async (hit: CapabilityHit) => {
    try {
      const res = await fetch(`/api/v1/registry/inspect/${encodeURIComponent(hit.key)}`)
      const body = await res.json() as { ok: boolean; data?: Capability; diagnostics?: string[] }
      if (!body.ok || !body.data) throw new Error(body.diagnostics?.join('; ') || 'inspect failed')
      onAdd(body.data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add capability')
    }
  }

  return (
    <aside className="panel" aria-label="Capability library">
      <div className="panel-head">Library</div>
      <div className="panel-body">
        <input
          className="search"
          type="search"
          placeholder="Search capabilities…"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
        {summary && (
          <p className="muted">
            Registry: {summary.capabilities} caps · {summary.implementations} impls
          </p>
        )}
        {busy && <p className="muted">Loading…</p>}
        {error && <p className="danger">{error}</p>}
        {hits.map(hit => (
          <button key={hit.key} type="button" className="cap-card" onClick={() => void addHit(hit)}>
            <strong>{hit.id}</strong>
            <span>{hit.key} · {hit.kind}</span>
            <em>{hit.implementation_count} implementation(s) — click to add</em>
          </button>
        ))}
        {!busy && hits.length === 0 && !error && <p className="muted">No matches.</p>}
      </div>
    </aside>
  )
}
