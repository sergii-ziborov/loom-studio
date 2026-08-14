import { useEffect, useState } from 'react'
import { registryImplementations, registryInspect } from '../api/client'
import type { ImplCompareReport } from '../model/compareImpls'
import { shortImplLabel } from '../model/compareImpls'
import { findCapability, describeInstance } from '../model/project'
import type { ImplementationHit, Instance, Project, Selection } from '../types'
import { capabilityKey, portTypeLabel } from '../types'
import { EvidenceChips } from './EvidenceChips'

interface SourceRefView {
  provider?: string
  entity_id?: string
  revision?: string
  path?: string
  notes?: string
}

interface Props {
  project: Project
  selection: Selection
  serverOk: boolean | null
  busy?: boolean
  compareReport?: ImplCompareReport | null
  onSelectImplementation: (instanceId: string, impl: string | null) => void
  onUpdateConfig: (instanceId: string, config: Instance['config']) => void
  onDeleteInstance: (instanceId: string) => void
  onRunWithImplementation?: (instanceId: string, impl: string | null) => void
  onCompareImplementations?: (instanceId: string, implIds: string[]) => void
}

export function Inspector({
  project,
  selection,
  serverOk,
  busy = false,
  compareReport = null,
  onSelectImplementation,
  onUpdateConfig,
  onDeleteInstance,
  onRunWithImplementation,
  onCompareImplementations,
}: Props) {
  if (!selection) {
    return (
      <aside className="panel right inspector-panel" aria-label="Inspector">
        <div className="panel-head">
          <span>Inspector</span>
          <span className="panel-head-sub">instance</span>
        </div>
        <div className="panel-body">
          <div className="insp-empty">
            <p className="insp-empty-title">No selection</p>
            <p className="muted">
              Click a node on the canvas to inspect its capability, ports, and
              swappable implementations.
            </p>
            <p className="muted">
              Project: <strong>{project.name}</strong> · {project.instances.length} nodes
            </p>
          </div>
        </div>
      </aside>
    )
  }

  if (selection.type === 'binding') {
    return (
      <aside className="panel right inspector-panel" aria-label="Inspector">
        <div className="panel-head">
          <span>Binding</span>
          <span className="panel-head-sub">edge</span>
        </div>
        <div className="panel-body">
          <div className="insp-desc">
            <h4>Connection</h4>
            <p className="muted">Typed edge between instance ports. Double-click the edge on the canvas to remove.</p>
          </div>
          <div className="insp-kv">
            <span className="muted">From</span>
            <code>{selection.from}</code>
            <span className="muted">To</span>
            <code>{selection.to}</code>
          </div>
        </div>
      </aside>
    )
  }

  const instance = project.instances.find(i => i.id === selection.id)
  if (!instance) {
    return (
      <aside className="panel right inspector-panel">
        <div className="panel-head">Inspector</div>
        <div className="panel-body">
          <p className="danger">Instance missing from project</p>
        </div>
      </aside>
    )
  }

  return (
    <InstanceInspector
      project={project}
      instance={instance}
      serverOk={serverOk}
      busy={busy}
      compareReport={compareReport?.instance_id === instance.id ? compareReport : null}
      onSelectImplementation={onSelectImplementation}
      onUpdateConfig={onUpdateConfig}
      onDeleteInstance={onDeleteInstance}
      onRunWithImplementation={onRunWithImplementation}
      onCompareImplementations={onCompareImplementations}
    />
  )
}

function InstanceInspector({
  project,
  instance,
  serverOk,
  busy,
  compareReport,
  onSelectImplementation,
  onUpdateConfig,
  onDeleteInstance,
  onRunWithImplementation,
  onCompareImplementations,
}: {
  project: Project
  instance: Instance
  serverOk: boolean | null
  busy: boolean
  compareReport: ImplCompareReport | null
  onSelectImplementation: (instanceId: string, impl: string | null) => void
  onUpdateConfig: (instanceId: string, config: Instance['config']) => void
  onDeleteInstance: (instanceId: string) => void
  onRunWithImplementation?: (instanceId: string, impl: string | null) => void
  onCompareImplementations?: (instanceId: string, implIds: string[]) => void
}) {
  const cap = findCapability(project, instance.capability)
  const [impls, setImpls] = useState<ImplementationHit[]>([])
  const [sourceRef, setSourceRef] = useState<SourceRefView | null>(null)
  const [configText, setConfigText] = useState(JSON.stringify(instance.config ?? {}, null, 2))
  const [configError, setConfigError] = useState('')

  useEffect(() => {
    setConfigText(JSON.stringify(instance.config ?? {}, null, 2))
    setConfigError('')
  }, [instance.id, instance.config])

  useEffect(() => {
    const key = capabilityKey(instance.capability)
    void registryImplementations(key)
      .then(r => setImpls(r.data ?? []))
      .catch(() => setImpls([]))
  }, [instance.capability.id, instance.capability.version])

  // ADR-0012: show Weavatrix / bootstrap source_ref for active implementation.
  useEffect(() => {
    const id = instance.implementation
    if (!id || !serverOk) {
      setSourceRef(null)
      return
    }
    let cancelled = false
    void registryInspect(id)
      .then(r => {
        if (cancelled) return
        const data = r.data as { source_ref?: SourceRefView } | undefined
        setSourceRef(data?.source_ref ?? null)
      })
      .catch(() => {
        if (!cancelled) setSourceRef(null)
      })
    return () => {
      cancelled = true
    }
  }, [instance.implementation, serverOk])

  const applyConfig = () => {
    try {
      const parsed = JSON.parse(configText) as Instance['config']
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('Config must be a JSON object')
      }
      onUpdateConfig(instance.id, parsed)
      setConfigError('')
    } catch (e) {
      setConfigError(e instanceof Error ? e.message : 'Invalid JSON')
    }
  }

  const flow = describeInstance(project, instance)
  const capKey = capabilityKey(instance.capability)
  const candidates = impls.filter(i => (i.status || '') === 'candidate').length

  return (
    <aside className="panel right inspector-panel" aria-label="Instance inspector">
      <div className="panel-head">
        <span>Instance</span>
        <span className="panel-head-sub">{instance.id}</span>
      </div>
      <div className="panel-body insp-body">
        {/* Dedicated description block */}
        <section className="insp-desc" aria-label="Description">
          <div className="insp-desc-kicker">
            {cap?.kind ?? 'node'} · {instance.id}
          </div>
          <h3 className="insp-desc-title">{cap?.id ?? instance.capability.id}</h3>
          <p className="insp-desc-flow">
            <span className="muted">Data flow</span>
            <code>{flow}</code>
          </p>
          <p className="insp-desc-text muted">
            This instance places capability <code>{capKey}</code> on the graph.
            Implementations are swappable backends — the capability contract stays
            fixed. Choose an impl below, then Run / Compare without rewiring edges.
          </p>
          {instance.implementation && (
            <p className="insp-desc-impl">
              Active: <code>{instance.implementation}</code>
            </p>
          )}
          {sourceRef?.entity_id && (
            <p className="insp-desc-impl" title={sourceRef.notes || 'ADR-0012 source_ref'}>
              source_ref:{' '}
              <code>
                {sourceRef.provider || '?'}:{sourceRef.entity_id}
                {sourceRef.revision ? `@${sourceRef.revision}` : ''}
              </code>
            </p>
          )}
        </section>

        <section className="insp-section">
          <h4 className="insp-section-title">Identity</h4>
          <div className="field">
            <span>Instance ID</span>
            <input value={instance.id} readOnly />
          </div>
          <div className="field">
            <span>Capability</span>
            <input value={capKey} readOnly title={capKey} />
          </div>
        </section>

        {cap && (
          <section className="insp-section">
            <h4 className="insp-section-title">Ports</h4>
            <div className="insp-ports">
              <div>
                <span className="muted lib-port-label">Inputs</span>
                <ul className="insp-port-list">
                  {cap.inputs.map(p => (
                    <li key={p.id}>
                      <code>{p.id}</code>
                      <span className="muted"> : {portTypeLabel(p.type)}</span>
                    </li>
                  ))}
                  {cap.inputs.length === 0 && <li className="muted">—</li>}
                </ul>
              </div>
              <div>
                <span className="muted lib-port-label">Outputs</span>
                <ul className="insp-port-list">
                  {cap.outputs.map(p => (
                    <li key={p.id}>
                      <code>{p.id}</code>
                      <span className="muted"> : {portTypeLabel(p.type)}</span>
                    </li>
                  ))}
                  {cap.outputs.length === 0 && <li className="muted">—</li>}
                </ul>
              </div>
            </div>
          </section>
        )}

        <section className="insp-section">
          <h4 className="insp-section-title">
            Implementations
            {impls.length > 0 ? ` (${impls.length})` : ''}
            {candidates > 0 ? (
              <span className="insp-cand-badge" title="Forge-registered candidates">
                {candidates} candidate
              </span>
            ) : null}
          </h4>
          <div className="field">
            <span>Selected</span>
            <select
              value={instance.implementation ?? ''}
              onChange={e => onSelectImplementation(instance.id, e.target.value || null)}
            >
              <option value="">(registry / pilot default)</option>
              {impls.map(imp => (
                <option key={imp.full_id} value={imp.full_id}>
                  {imp.full_id} · {imp.status || 'candidate'}
                </option>
              ))}
            </select>
          </div>

          {impls.length > 0 && (
            <div className="impl-swap">
              <p className="muted" style={{ marginBottom: 6 }}>
                Swap (graph structure unchanged)
              </p>
              <div className="impl-swap-list">
                <button
                  type="button"
                  className={`impl-chip${!instance.implementation ? ' active' : ''}`}
                  disabled={busy}
                  onClick={() => onSelectImplementation(instance.id, null)}
                >
                  default
                </button>
                {impls.map(imp => {
                  const active = instance.implementation === imp.full_id
                  const isCand = (imp.status || '') === 'candidate'
                  return (
                    <div
                      key={imp.full_id}
                      className={`impl-row${active ? ' active' : ''}${isCand ? ' candidate' : ''}`}
                    >
                      <div className="impl-row-main">
                        <button
                          type="button"
                          className="impl-chip"
                          disabled={busy}
                          title={`${imp.package} · ${imp.source_kind}${imp.notes ? ` · ${imp.notes}` : ''}`}
                          onClick={() => onSelectImplementation(instance.id, imp.full_id)}
                        >
                          {imp.full_id.replace(/@\d+$/, '')}
                          {isCand ? ' · cand' : ''}
                        </button>
                        {onRunWithImplementation && (
                          <button
                            type="button"
                            className="btn primary impl-run"
                            disabled={busy || serverOk !== true}
                            title="Select this impl and run the graph"
                            onClick={() => onRunWithImplementation(instance.id, imp.full_id)}
                          >
                            Run
                          </button>
                        )}
                      </div>
                      <EvidenceChips status={imp.status} evidence={imp.evidence} compact />
                    </div>
                  )
                })}
              </div>
              {onRunWithImplementation && (
                <button
                  type="button"
                  className="btn primary"
                  style={{ marginTop: 8, width: '100%' }}
                  disabled={busy || serverOk !== true}
                  onClick={() =>
                    onRunWithImplementation(instance.id, instance.implementation ?? null)
                  }
                >
                  Run with current impl
                </button>
              )}
              {onCompareImplementations && impls.length >= 2 && (
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 8, width: '100%' }}
                  disabled={busy || serverOk !== true}
                  title="Run once per implementation; compare timings. Not Gate E."
                  onClick={() =>
                    onCompareImplementations(
                      instance.id,
                      impls.map(i => i.full_id),
                    )
                  }
                >
                  Compare all ({impls.length})
                </button>
              )}
              {compareReport && compareReport.instance_id === instance.id && (
                <CompareResults report={compareReport} />
              )}
            </div>
          )}
          {impls.length === 0 && (
            <p className="muted">
              No registry implementations for this capability yet. Use{' '}
              <strong>Forge</strong> to draft candidates from a Cargo path.
            </p>
          )}
        </section>

        <section className="insp-section">
          <h4 className="insp-section-title">Config</h4>
          <div className="field">
            <span>JSON object</span>
            <textarea
              className="insp-config"
              value={configText}
              onChange={e => setConfigText(e.target.value)}
              spellCheck={false}
            />
          </div>
          {configError && <p className="danger">{configError}</p>}
          <button type="button" className="btn" onClick={applyConfig}>
            Apply config
          </button>
        </section>

        <section className="insp-section insp-danger-zone">
          <button
            type="button"
            className="btn"
            onClick={() => onDeleteInstance(instance.id)}
          >
            Remove instance
          </button>
        </section>
      </div>
    </aside>
  )
}

function CompareResults({ report }: { report: ImplCompareReport }) {
  return (
    <div className="compare-panel" role="region" aria-label="Implementation compare">
      <p className="muted" style={{ margin: '10px 0 6px' }}>
        Compare · {report.rows.length} runs
        {report.all_match ? (
          <span className="ok"> · outputs match</span>
        ) : (
          <span className="danger"> · outputs differ</span>
        )}
        {report.fastest && (
          <span className="muted">
            {' '}
            · fastest <code>{shortImplLabel(report.fastest)}</code>
          </span>
        )}
      </p>
      <p className="muted" style={{ fontSize: 11, marginBottom: 6 }}>
        node = server trace · wall = client RTT (not Gate E)
      </p>
      <div className="compare-table">
        <div className="compare-head">
          <span>impl</span>
          <span>node</span>
          <span>wall</span>
          <span>out</span>
        </div>
        {report.rows.map(row => {
          const isFast = report.fastest === row.implementation
          return (
            <div
              key={row.implementation}
              className={`compare-row${isFast && row.ok ? ' fastest' : ''}${!row.ok ? ' bad' : ''}`}
            >
              <span className="compare-impl" title={row.implementation}>
                {row.label}
                {isFast && row.ok ? ' ★' : ''}
              </span>
              <span className="ms">
                {row.node_ms != null ? `${row.node_ms.toFixed(2)}` : '—'}
              </span>
              <span className="ms">{row.wall_ms.toFixed(0)}</span>
              <span className={row.ok ? (row.match_ref === false ? 'danger' : 'ok') : 'danger'}>
                {!row.ok ? 'ERR' : row.match_ref === false ? '≠' : '≡'}
              </span>
            </div>
          )
        })}
      </div>
      {report.rows.some(r => r.error) && (
        <ul className="muted" style={{ fontSize: 11, marginTop: 6 }}>
          {report.rows
            .filter(r => r.error)
            .map(r => (
              <li key={r.implementation}>
                {r.label}: {r.error}
              </li>
            ))}
        </ul>
      )}
    </div>
  )
}
