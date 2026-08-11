import { useEffect, useState } from 'react'
import { registryImplementations } from '../api/client'
import { findCapability, describeInstance } from '../model/project'
import type { ImplementationHit, Instance, Project, Selection } from '../types'
import { capabilityKey } from '../types'

interface Props {
  project: Project
  selection: Selection
  serverOk: boolean | null
  busy?: boolean
  onSelectImplementation: (instanceId: string, impl: string | null) => void
  onUpdateConfig: (instanceId: string, config: Instance['config']) => void
  onDeleteInstance: (instanceId: string) => void
  /** Swap impl (persist on graph) then run playground. */
  onRunWithImplementation?: (instanceId: string, impl: string | null) => void
}

export function Inspector({
  project,
  selection,
  serverOk,
  busy = false,
  onSelectImplementation,
  onUpdateConfig,
  onDeleteInstance,
  onRunWithImplementation,
}: Props) {
  if (!selection) {
    return (
      <aside className="panel right" aria-label="Inspector">
        <div className="panel-head">Inspector</div>
        <div className="panel-body">
          <p className="muted">Select an instance on the canvas. Bindings are typed ports between instances.</p>
          <p className="muted">Project: <strong>{project.name}</strong> ({project.instances.length} nodes)</p>
        </div>
      </aside>
    )
  }

  if (selection.type === 'binding') {
    return (
      <aside className="panel right" aria-label="Inspector">
        <div className="panel-head">Binding</div>
        <div className="panel-body">
          <p className="muted">from</p>
          <p><code>{selection.from}</code></p>
          <p className="muted">to</p>
          <p><code>{selection.to}</code></p>
        </div>
      </aside>
    )
  }

  const instance = project.instances.find(i => i.id === selection.id)
  if (!instance) {
    return (
      <aside className="panel right">
        <div className="panel-head">Inspector</div>
        <div className="panel-body"><p className="danger">Instance missing</p></div>
      </aside>
    )
  }

  return (
    <InstanceInspector
      project={project}
      instance={instance}
      serverOk={serverOk}
      busy={busy}
      onSelectImplementation={onSelectImplementation}
      onUpdateConfig={onUpdateConfig}
      onDeleteInstance={onDeleteInstance}
      onRunWithImplementation={onRunWithImplementation}
    />
  )
}

function InstanceInspector({
  project,
  instance,
  serverOk,
  busy,
  onSelectImplementation,
  onUpdateConfig,
  onDeleteInstance,
  onRunWithImplementation,
}: {
  project: Project
  instance: Instance
  serverOk: boolean | null
  busy: boolean
  onSelectImplementation: (instanceId: string, impl: string | null) => void
  onUpdateConfig: (instanceId: string, config: Instance['config']) => void
  onDeleteInstance: (instanceId: string) => void
  onRunWithImplementation?: (instanceId: string, impl: string | null) => void
}) {
  const cap = findCapability(project, instance.capability)
  const [impls, setImpls] = useState<ImplementationHit[]>([])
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

  return (
    <aside className="panel right" aria-label="Inspector">
      <div className="panel-head">Instance</div>
      <div className="panel-body">
        <div className="field">
          <span>ID</span>
          <input value={instance.id} readOnly />
        </div>
        <div className="field">
          <span>Capability</span>
          <input value={capabilityKey(instance.capability)} readOnly />
        </div>
        <p className="muted">{describeInstance(project, instance)}</p>

        {cap && (
          <>
            <p className="muted">Inputs</p>
            <ul className="muted">
              {cap.inputs.map(p => (
                <li key={p.id}><code>{p.id}</code></li>
              ))}
              {cap.inputs.length === 0 && <li>—</li>}
            </ul>
            <p className="muted">Outputs</p>
            <ul className="muted">
              {cap.outputs.map(p => (
                <li key={p.id}><code>{p.id}</code></li>
              ))}
              {cap.outputs.length === 0 && <li>—</li>}
            </ul>
          </>
        )}

        <div className="field">
          <span>Implementation</span>
          <select
            value={instance.implementation ?? ''}
            onChange={e => onSelectImplementation(instance.id, e.target.value || null)}
          >
            <option value="">(registry / pilot default)</option>
            {impls.map(imp => (
              <option key={imp.full_id} value={imp.full_id}>
                {imp.full_id} · {imp.source_kind}
              </option>
            ))}
          </select>
        </div>

        {impls.length > 0 && (
          <div className="impl-swap">
            <p className="muted" style={{ marginBottom: 6 }}>
              Swap implementation (graph stays the same)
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
                return (
                  <div key={imp.full_id} className={`impl-row${active ? ' active' : ''}`}>
                    <button
                      type="button"
                      className="impl-chip"
                      disabled={busy}
                      title={`${imp.package} · ${imp.source_kind}`}
                      onClick={() => onSelectImplementation(instance.id, imp.full_id)}
                    >
                      {imp.full_id.replace(/@\d+$/, '')}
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
                )
              })}
            </div>
            {onRunWithImplementation && (
              <button
                type="button"
                className="btn primary"
                style={{ marginTop: 8, width: '100%' }}
                disabled={busy || serverOk !== true}
                onClick={() => onRunWithImplementation(instance.id, instance.implementation ?? null)}
              >
                Run with current impl
              </button>
            )}
          </div>
        )}

        <div className="field" style={{ marginTop: 12 }}>
          <span>Config (JSON)</span>
          <textarea value={configText} onChange={e => setConfigText(e.target.value)} />
        </div>
        {configError && <p className="danger">{configError}</p>}
        <button type="button" className="btn" onClick={applyConfig}>Apply config</button>
        <button
          type="button"
          className="btn"
          style={{ marginTop: 8, marginLeft: 8 }}
          onClick={() => onDeleteInstance(instance.id)}
        >
          Remove instance
        </button>
      </div>
    </aside>
  )
}
