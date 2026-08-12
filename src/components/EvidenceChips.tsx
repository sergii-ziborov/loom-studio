import type { AxisFact, LifecycleStatus } from '../types'

const AXIS_ORDER = ['build', 'conformance', 'benchmark', 'license', 'security'] as const

export function statusClass(status: LifecycleStatus | undefined): string {
  switch (status) {
    case 'admitted':
      return 'ev-status admitted'
    case 'conformant':
      return 'ev-status conformant'
    case 'candidate':
      return 'ev-status candidate'
    case 'inventory_only':
      return 'ev-status inventory'
    default:
      return 'ev-status unknown'
  }
}

export function axisClass(fact: AxisFact | undefined): string {
  switch (fact) {
    case 'pass':
      return 'ev-axis pass'
    case 'fail':
      return 'ev-axis fail'
    case 'absent':
      return 'ev-axis absent'
    case 'unknown':
      return 'ev-axis unknown'
    default:
      return 'ev-axis unknown'
  }
}

/** Lifecycle chip + optional compact evidence axes (ADR-0008). */
export function EvidenceChips({
  status,
  evidence,
  notes,
  compact = false,
}: {
  status?: LifecycleStatus | null
  evidence?: Record<string, AxisFact> | null
  notes?: string | null
  compact?: boolean
}) {
  const st = status || 'candidate'
  const axes = evidence
    ? AXIS_ORDER.filter(k => evidence[k] != null).map(k => [k, evidence[k]!] as const)
    : []

  return (
    <div className={`evidence-chips${compact ? ' compact' : ''}`}>
      <span className={statusClass(st)} title="Lifecycle label (not a readiness %)">
        {st}
      </span>
      {!compact &&
        axes.map(([k, v]) => (
          <span key={k} className={axisClass(v)} title={`${k}: ${v}`}>
            {k}:{v}
          </span>
        ))}
      {compact && axes.length > 0 && (
        <span className="ev-axis muted" title={axes.map(([k, v]) => `${k}=${v}`).join(' · ')}>
          {axes.filter(([, v]) => v === 'pass').length}/{axes.length} pass
        </span>
      )}
      {notes && !compact && (
        <span className="ev-notes muted" title={notes}>
          {notes}
        </span>
      )}
    </div>
  )
}
