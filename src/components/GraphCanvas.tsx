import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent } from 'react'
import { WVX_CAP_MIME } from './LibraryPanel'
import {
  EDGE_DROP_HIT_PX,
  NODE_ACCENT_W,
  NODE_RX,
  NODE_TEXT_X,
  NODE_W,
  PORT_R,
  bindingPath,
  distancePointToSegment,
  ghostPath,
  nodeHeight,
  portY,
  truncateLabel,
} from '../model/geometry'
import type { EdgePorts } from '../model/insertOnEdge'
import { bindingKey } from '../model/insertOnEdge'
import { findCapability } from '../model/project'
import type { Capability, PortPath, Project, Selection, UiPosition } from '../types'
import { capabilityKey, portTypeLabel } from '../types'

interface Props {
  project: Project
  selection: Selection
  connectFrom: PortPath | null
  runHighlight: Set<string>
  /** Keys like `a.bytes->b.bytes` for type-mismatch edges */
  edgeErrors?: Set<string>
  /** Projection chrome: design | run (subtle canvas styling). */
  projection?: 'design' | 'run'
  onSelect: (sel: Selection) => void
  onMove: (id: string, pos: UiPosition) => void
  onPortClick: (path: PortPath, isOutput: boolean) => void
  onDisconnect?: (from: PortPath, to: PortPath) => void
  /** Drop capability from Library onto empty canvas at SVG coords. */
  onDropCapability?: (capability: Capability, position: UiPosition) => void
  /** Drop capability onto a binding (insert-on-edge when types allow). */
  onDropOnEdge?: (
    capability: Capability,
    edge: EdgePorts,
    position: UiPosition,
  ) => void
}

export function GraphCanvas({
  project,
  selection,
  connectFrom,
  runHighlight,
  edgeErrors,
  projection = 'design',
  onSelect,
  onMove,
  onPortClick,
  onDisconnect,
  onDropCapability,
  onDropOnEdge,
}: Props) {
  const drag = useRef<{ id: string; ox: number; oy: number; moved: boolean } | null>(null)
  const skipClick = useRef(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const [dropEdgeKey, setDropEdgeKey] = useState<string | null>(null)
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

  const findEdgeNear = useCallback((p: UiPosition): EdgePorts | null => {
    let best: { edge: EdgePorts; dist: number } | null = null
    for (const b of project.bindings) {
      const fromPt = portAnchor(b.from.instance, b.from.port, 'out')
      const toPt = portAnchor(b.to.instance, b.to.port, 'in')
      if (!fromPt || !toPt) continue
      // Use segment between port anchors (good enough vs full cubic for hit).
      const d = distancePointToSegment(p, fromPt, toPt)
      if (d <= EDGE_DROP_HIT_PX && (!best || d < best.dist)) {
        best = { edge: { from: b.from, to: b.to }, dist: d }
      }
    }
    return best?.edge ?? null
  }, [project.bindings, portAnchor])

  const onDragOver = (e: ReactDragEvent) => {
    if (!onDropCapability && !onDropOnEdge) return
    if ([...e.dataTransfer.types].includes(WVX_CAP_MIME) || e.dataTransfer.types.includes('text/plain')) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      const p = clientToSvg(e.clientX, e.clientY)
      if (p && onDropOnEdge) {
        const edge = findEdgeNear(p)
        setDropEdgeKey(edge ? bindingKey(edge) : null)
      }
    }
  }

  const onDragLeave = (e: ReactDragEvent) => {
    // Leaving the wrap clears edge highlight (ignore children).
    if (e.currentTarget === e.target) setDropEdgeKey(null)
  }

  const onDrop = (e: ReactDragEvent) => {
    if (!onDropCapability && !onDropOnEdge) return
    const raw = e.dataTransfer.getData(WVX_CAP_MIME) || e.dataTransfer.getData('text/plain')
    if (!raw) return
    e.preventDefault()
    setDropEdgeKey(null)
    try {
      const cap = JSON.parse(raw) as Capability
      if (!cap?.id || !cap?.version) return
      const p = clientToSvg(e.clientX, e.clientY)
      if (!p) return
      const place = { x: Math.max(8, p.x - NODE_W / 2), y: Math.max(8, p.y - 40) }
      const edge = onDropOnEdge ? findEdgeNear(p) : null
      if (edge && onDropOnEdge) {
        onDropOnEdge(cap, edge, place)
        return
      }
      onDropCapability?.(cap, place)
    } catch {
      /* not a capability payload */
    }
  }

  return (
    <div
      ref={wrapRef}
      className={
        `canvas-wrap projection-${projection}` +
        `${connectFrom ? ' connecting' : ''}` +
        `${onDropCapability || onDropOnEdge ? ' drop-target' : ''}` +
        `${dropEdgeKey ? ' dropping-edge' : ''}`
      }
      onPointerDown={e => {
        if (e.target === e.currentTarget || (e.target as Element).classList?.contains('canvas-bg')) {
          onSelect(null)
        }
      }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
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
            const geo = bindingPath(fromPt, toPt, undefined, 18, i)
            const fromKey = `${b.from.instance}.${b.from.port}`
            const toKey = `${b.to.instance}.${b.to.port}`
            const selected = selection?.type === 'binding'
              && selection.from === fromKey
              && selection.to === toKey
            const ran = runHighlight.has(b.from.instance) && runHighlight.has(b.to.instance)
            const errKey = `${fromKey}->${toKey}`
            const edgeKey = `${fromKey}->${toKey}`
            const hasError = edgeErrors?.has(errKey) || edgeErrors?.has(`${fromKey}→${toKey}`)
            const dropTarget = dropEdgeKey === edgeKey || dropEdgeKey === bindingKey(b)
            const marker = hasError
              ? 'url(#arrow-error)'
              : dropTarget
                ? 'url(#arrow-active)'
                : selected
                  ? 'url(#arrow-active)'
                  : ran
                    ? 'url(#arrow-run)'
                    : 'url(#arrow)'
            const labelText = dropTarget
              ? '⬇ drop to insert'
              : hasError
                ? '⚠ type mismatch'
                : `${b.from.port} → ${b.to.port}`
            // Approximate label width for backdrop pill (monospace ~6.2px/char).
            const labelW = Math.max(48, Math.min(160, labelText.length * 6.2 + 14))
            const labelH = 16
            return (
              <g
                key={`${fromKey}->${toKey}-${i}`}
                className={
                  `edge-group` +
                  `${selected ? ' selected' : ''}` +
                  `${ran ? ' ran' : ''}` +
                  `${hasError ? ' error' : ''}` +
                  `${dropTarget ? ' drop-target-edge' : ''}`
                }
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
                <rect
                  className="edge-port-label-bg"
                  x={geo.label.x - labelW / 2}
                  y={geo.label.y - labelH / 2 - 1}
                  width={labelW}
                  height={labelH}
                  rx={4}
                  ry={4}
                />
                <text
                  className="edge-port-label"
                  x={geo.label.x}
                  y={geo.label.y + 3.5}
                  textAnchor="middle"
                >
                  {labelText}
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
            const implShort = truncateLabel(
              (inst.implementation || 'default').replace(/@\d+$/, ''),
              26,
            )
            const title = truncateLabel(inst.id, 22)
            const capKey = truncateLabel(capabilityKey(inst.capability), 28)
            const clipId = `node-clip-${inst.id}`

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
                <defs>
                  <clipPath id={clipId}>
                    <rect width={NODE_W} height={h} rx={NODE_RX} ry={NODE_RX} />
                  </clipPath>
                </defs>
                <rect className="node-shadow" width={NODE_W} height={h} rx={NODE_RX} ry={NODE_RX} />
                <rect className="node-body" width={NODE_W} height={h} rx={NODE_RX} ry={NODE_RX} />
                {/* Accent clipped to the same rounded card — left edge matches body radius. */}
                <g clipPath={`url(#${clipId})`}>
                  <rect className="node-accent" x={0} y={0} width={NODE_ACCENT_W} height={h} />
                </g>
                <text className="node-kind" x={NODE_TEXT_X} y={18}>
                  {truncateLabel(cap?.kind ?? 'cap', 18)}
                </text>
                <text className="node-title" x={NODE_TEXT_X} y={36}>
                  {title}
                  <title>{inst.id}</title>
                </text>
                <text className="node-sub" x={NODE_TEXT_X} y={52}>
                  {capKey}
                  <title>{capabilityKey(inst.capability)}</title>
                </text>
                <text className="node-impl" x={NODE_TEXT_X} y={h - 14}>
                  {implShort}
                  <title>{inst.implementation || 'default'}</title>
                </text>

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
                    <text className="port-label in" x={NODE_TEXT_X} y={portY(idx) + 3}>
                      {truncateLabel(port.id, 12)}
                      <title>{`${port.id}: ${portTypeLabel(port.type)}`}</title>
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
                    <text className="port-label out" x={NODE_W - NODE_TEXT_X} y={portY(idx) + 3} textAnchor="end">
                      {truncateLabel(port.id, 12)}
                      <title>{`${port.id}: ${portTypeLabel(port.type)}`}</title>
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
          <span>Drag a capability from the library, or load the pilot fixture.</span>
        </div>
      )}
      {project.instances.length > 0 && !connectFrom && projection === 'design' && (
        <div className="canvas-hint muted">
          Drag library onto canvas or onto an edge to insert · double-click edge to remove
        </div>
      )}
      {connectFrom && (
        <div className="connect-hint">
          Connecting <code>{connectFrom.instance}.{connectFrom.port}</code>
          {' '}→ click an input port · Esc to cancel · double-click edge to remove
        </div>
      )}
      {dropEdgeKey && (
        <div className="connect-hint drop-edge-hint">
          Release to insert on edge <code>{dropEdgeKey.replace('->', ' → ')}</code>
        </div>
      )}
    </div>
  )
}
