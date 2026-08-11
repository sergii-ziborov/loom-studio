import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import {
  NODE_W,
  PORT_R,
  bindingPath,
  ghostPath,
  nodeHeight,
  portY,
} from '../model/geometry'
import { findCapability } from '../model/project'
import type { PortPath, Project, Selection, UiPosition } from '../types'
import { capabilityKey, portTypeLabel } from '../types'

interface Props {
  project: Project
  selection: Selection
  connectFrom: PortPath | null
  runHighlight: Set<string>
  /** Keys like `a.bytes->b.bytes` for type-mismatch edges */
  edgeErrors?: Set<string>
  onSelect: (sel: Selection) => void
  onMove: (id: string, pos: UiPosition) => void
  onPortClick: (path: PortPath, isOutput: boolean) => void
  onDisconnect?: (from: PortPath, to: PortPath) => void
}

export function GraphCanvas({
  project,
  selection,
  connectFrom,
  runHighlight,
  edgeErrors,
  onSelect,
  onMove,
  onPortClick,
  onDisconnect,
}: Props) {
  const drag = useRef<{ id: string; ox: number; oy: number; moved: boolean } | null>(null)
  const skipClick = useRef(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const [, bump] = useState(0)

  const nodeMap = useMemo(
    () => new Map(project.instances.map(i => [i.id, i])),
    [project.instances],
  )

  const bounds = useMemo(() => {
    let maxX = 900
    let maxY = 560
    for (const inst of project.instances) {
      const cap = findCapability(project, inst.capability)
      const h = nodeHeight(cap?.inputs.length ?? 0, cap?.outputs.length ?? 0)
      const x = (inst.ui?.x ?? 0) + NODE_W + 80
      const y = (inst.ui?.y ?? 0) + h + 80
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
    return { w: maxX, h: maxY }
  }, [project])

  const clientToSvg = useCallback((clientX: number, clientY: number): UiPosition | null => {
    const svg = svgRef.current
    if (!svg) return null
    const pt = svg.createSVGPoint()
    pt.x = clientX
    pt.y = clientY
    const ctm = svg.getScreenCTM()?.inverse()
    if (!ctm) return null
    const p = pt.matrixTransform(ctm)
    return { x: p.x, y: p.y }
  }, [])

  const portAnchor = useCallback((
    instanceId: string,
    portId: string,
    side: 'in' | 'out',
  ): { x: number; y: number } | null => {
    const inst = nodeMap.get(instanceId)
    if (!inst?.ui) return null
    const cap = findCapability(project, inst.capability)
    const list = side === 'out' ? cap?.outputs ?? [] : cap?.inputs ?? []
    let idx = list.findIndex(p => p.id === portId)
    if (idx < 0) idx = 0
    return {
      x: inst.ui.x + (side === 'out' ? NODE_W : 0),
      y: inst.ui.y + portY(idx),
    }
  }, [nodeMap, project])

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current
      const p = clientToSvg(e.clientX, e.clientY)
      if (connectFrom && p) setCursor(p)
      if (!d || !p) return
      d.moved = true
      onMove(d.id, { x: Math.max(8, p.x - d.ox), y: Math.max(8, p.y - d.oy) })
    }
    const up = () => {
      if (drag.current?.moved) skipClick.current = true
      drag.current = null
      bump(n => n + 1)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [clientToSvg, connectFrom, onMove])

  const startDrag = (id: string, e: ReactPointerEvent) => {
    if (e.button !== 0 || connectFrom) return
    const inst = nodeMap.get(id)
    const pos = inst?.ui ?? { x: 0, y: 0 }
    const p = clientToSvg(e.clientX, e.clientY)
    if (!p) return
    e.preventDefault()
    e.stopPropagation()
    drag.current = { id, ox: p.x - pos.x, oy: p.y - pos.y, moved: false }
    onSelect({ type: 'instance', id })
  }

  const ghostFrom = connectFrom
    ? portAnchor(connectFrom.instance, connectFrom.port, 'out')
    : null

  return (
    <div
      ref={wrapRef}
      className={`canvas-wrap${connectFrom ? ' connecting' : ''}`}
      onPointerDown={e => {
        if (e.target === e.currentTarget || (e.target as Element).classList?.contains('canvas-bg')) {
          onSelect(null)
        }
      }}
    >
      <svg
        ref={svgRef}
        className="canvas-svg"
        width={bounds.w}
        height={bounds.h}
        viewBox={`0 0 ${bounds.w} ${bounds.h}`}
        role="application"
        aria-label="WVX graph canvas"
      >
        <defs>
          <pattern id="dot-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" className="grid-dot" />
          </pattern>
          {/* Solid fill — CSS variables often fail inside SVG markers */}
          <marker
            id="arrow"
            viewBox="0 0 12 12"
            refX="10"
            refY="6"
            markerWidth="8"
            markerHeight="8"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 1 L 10 6 L 0 11 z" className="arrow-head" />
          </marker>
          <marker
            id="arrow-active"
            viewBox="0 0 12 12"
            refX="10"
            refY="6"
            markerWidth="8"
            markerHeight="8"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 1 L 10 6 L 0 11 z" className="arrow-head active" />
          </marker>
          <marker
            id="arrow-run"
            viewBox="0 0 12 12"
            refX="10"
            refY="6"
            markerWidth="8"
            markerHeight="8"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 1 L 10 6 L 0 11 z" className="arrow-head run" />
          </marker>
          <marker
            id="arrow-error"
            viewBox="0 0 12 12"
            refX="10"
            refY="6"
            markerWidth="8"
            markerHeight="8"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 1 L 10 6 L 0 11 z" className="arrow-head error" />
          </marker>
        </defs>

        <rect className="canvas-bg" x={0} y={0} width={bounds.w} height={bounds.h} fill="url(#dot-grid)" />

        {/* Edges under nodes */}
        <g className="edges-layer">
          {project.bindings.map((b, i) => {
            const fromPt = portAnchor(b.from.instance, b.from.port, 'out')
            const toPt = portAnchor(b.to.instance, b.to.port, 'in')
            if (!fromPt || !toPt) return null
            const geo = bindingPath(fromPt, toPt)
            const fromKey = `${b.from.instance}.${b.from.port}`
            const toKey = `${b.to.instance}.${b.to.port}`
            const selected = selection?.type === 'binding'
              && selection.from === fromKey
              && selection.to === toKey
            const ran = runHighlight.has(b.from.instance) && runHighlight.has(b.to.instance)
            const errKey = `${fromKey}->${toKey}`
            const hasError = edgeErrors?.has(errKey) || edgeErrors?.has(`${fromKey}→${toKey}`)
            const marker = hasError
              ? 'url(#arrow-error)'
              : selected
                ? 'url(#arrow-active)'
                : ran
                  ? 'url(#arrow-run)'
                  : 'url(#arrow)'
            return (
              <g
                key={`${fromKey}->${toKey}-${i}`}
                className={`edge-group${selected ? ' selected' : ''}${ran ? ' ran' : ''}${hasError ? ' error' : ''}`}
                onPointerDown={e => {
                  e.stopPropagation()
                  onSelect({ type: 'binding', from: fromKey, to: toKey })
                }}
                onDoubleClick={e => {
                  e.stopPropagation()
                  onDisconnect?.(b.from, b.to)
                }}
              >
                <path d={geo.d} className="edge-hit" />
                <path d={geo.d} className="edge-line" markerEnd={marker} />
                <text
                  className="edge-port-label"
                  x={geo.label.x}
                  y={geo.label.y - 8}
                  textAnchor="middle"
                >
                  {hasError ? '⚠ type mismatch' : `${b.from.port} → ${b.to.port}`}
                </text>
              </g>
            )
          })}

          {ghostFrom && cursor && (
            <path
              className="edge-ghost"
              d={ghostPath(ghostFrom, cursor)}
              markerEnd="url(#arrow-active)"
            />
          )}
        </g>

        <g className="nodes-layer">
          {project.instances.map(inst => {
            const pos = inst.ui ?? { x: 40, y: 40 }
            const cap = findCapability(project, inst.capability)
            const inputs = cap?.inputs ?? []
            const outputs = cap?.outputs ?? []
            const h = nodeHeight(inputs.length, outputs.length)
            const selected = selection?.type === 'instance' && selection.id === inst.id
            const connecting = connectFrom?.instance === inst.id
            const ran = runHighlight.has(inst.id)
            const implShort = (inst.implementation || 'default').replace(/@\d+$/, '')

            return (
              <g
                key={inst.id}
                className={`node${selected || connecting ? ' selected' : ''}${ran ? ' ran' : ''}`}
                transform={`translate(${pos.x} ${pos.y})`}
                onPointerDown={e => startDrag(inst.id, e)}
                onClick={e => {
                  e.stopPropagation()
                  if (skipClick.current) {
                    skipClick.current = false
                    return
                  }
                  onSelect({ type: 'instance', id: inst.id })
                }}
              >
                <rect className="node-shadow" width={NODE_W} height={h} rx={14} />
                <rect className="node-body" width={NODE_W} height={h} rx={14} />
                <rect className="node-accent" width={5} height={h} rx={2} />
                <text className="node-kind" x={16} y={20}>{cap?.kind ?? 'cap'}</text>
                <text className="node-title" x={16} y={40}>{inst.id}</text>
                <text className="node-sub" x={16} y={56}>{capabilityKey(inst.capability)}</text>
                <text className="node-impl" x={16} y={h - 12}>{implShort}</text>

                {inputs.map((port, idx) => (
                  <g key={`in-${port.id}`} className="port-group">
                    <circle
                      className={`port in${connectFrom ? ' hot' : ''}`}
                      cx={0}
                      cy={portY(idx)}
                      r={PORT_R}
                      onPointerDown={e => {
                        e.stopPropagation()
                        onPortClick({ instance: inst.id, port: port.id }, false)
                      }}
                    />
                    <text className="port-label in" x={12} y={portY(idx) + 3}>
                      {port.id}
                      <title>{portTypeLabel(port.type)}</title>
                    </text>
                  </g>
                ))}
                {outputs.map((port, idx) => (
                  <g key={`out-${port.id}`} className="port-group">
                    <circle
                      className={`port out${connectFrom?.instance === inst.id && connectFrom.port === port.id ? ' active' : ''}`}
                      cx={NODE_W}
                      cy={portY(idx)}
                      r={PORT_R}
                      onPointerDown={e => {
                        e.stopPropagation()
                        onPortClick({ instance: inst.id, port: port.id }, true)
                      }}
                    />
                    <text className="port-label out" x={NODE_W - 12} y={portY(idx) + 3} textAnchor="end">
                      {port.id}
                      <title>{portTypeLabel(port.type)}</title>
                    </text>
                  </g>
                ))}
              </g>
            )
          })}
        </g>
      </svg>

      {project.instances.length === 0 && (
        <div className="canvas-empty">
          <strong>Empty graph</strong>
          <span>Add a capability from the library, or load the pilot fixture.</span>
        </div>
      )}
      {connectFrom && (
        <div className="connect-hint">
          Connecting <code>{connectFrom.instance}.{connectFrom.port}</code>
          {' '}→ click an input port · Esc to cancel · double-click edge to remove
        </div>
      )}
    </div>
  )
}
