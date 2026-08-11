import { useCallback, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { findCapability } from '../model/project'
import type { PortPath, Project, Selection, UiPosition } from '../types'
import { capabilityKey, portTypeLabel } from '../types'

const NODE_W = 200
const NODE_H = 88

interface Props {
  project: Project
  selection: Selection
  connectFrom: PortPath | null
  runHighlight: Set<string>
  onSelect: (sel: Selection) => void
  onMove: (id: string, pos: UiPosition) => void
  onPortClick: (path: PortPath, isOutput: boolean) => void
}

export function GraphCanvas({
  project,
  selection,
  connectFrom,
  runHighlight,
  onSelect,
  onMove,
  onPortClick,
}: Props) {
  const drag = useRef<{ id: string; ox: number; oy: number } | null>(null)
  const [, bump] = useState(0)
  const svgRef = useRef<SVGSVGElement>(null)

  const nodeMap = useMemo(
    () => new Map(project.instances.map(i => [i.id, i])),
    [project.instances],
  )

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

  const onPointerMove = useCallback((e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = clientToSvg(e.clientX, e.clientY)
    if (!p) return
    onMove(d.id, { x: p.x - d.ox, y: p.y - d.oy })
  }, [clientToSvg, onMove])

  const onPointerUp = useCallback(() => {
    drag.current = null
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    bump(n => n + 1)
  }, [onPointerMove])

  const startDrag = (id: string, e: ReactPointerEvent) => {
    if (e.button !== 0) return
    const inst = nodeMap.get(id)
    const pos = inst?.ui ?? { x: 0, y: 0 }
    const p = clientToSvg(e.clientX, e.clientY)
    if (!p) return
    e.preventDefault()
    e.stopPropagation()
    drag.current = { id, ox: p.x - pos.x, oy: p.y - pos.y }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    onSelect({ type: 'instance', id })
  }

  return (
    <div className="canvas-wrap" onPointerDown={() => onSelect(null)}>
      <svg ref={svgRef} className="canvas-svg" width={1400} height={900}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--border-strong)" />
          </marker>
        </defs>

        {project.bindings.map((b, i) => {
          const from = nodeMap.get(b.from.instance)
          const to = nodeMap.get(b.to.instance)
          if (!from?.ui || !to?.ui) return null
          const fromCap = findCapability(project, from.capability)
          const toCap = findCapability(project, to.capability)
          const fromOutIdx = Math.max(0, fromCap?.outputs.findIndex(p => p.id === b.from.port) ?? 0)
          const toInIdx = Math.max(0, toCap?.inputs.findIndex(p => p.id === b.to.port) ?? 0)
          const x1 = from.ui.x + NODE_W
          const y1 = from.ui.y + 36 + fromOutIdx * 16
          const x2 = to.ui.x
          const y2 = to.ui.y + 36 + toInIdx * 16
          const mx = (x1 + x2) / 2
          const key = `${b.from.instance}.${b.from.port}->${b.to.instance}.${b.to.port}`
          const selected = selection?.type === 'binding'
            && selection.from === `${b.from.instance}.${b.from.port}`
            && selection.to === `${b.to.instance}.${b.to.port}`
          const ran = runHighlight.has(b.from.instance) && runHighlight.has(b.to.instance)
          return (
            <path
              key={`${key}-${i}`}
              className={`edge${selected ? ' selected' : ''}${ran ? ' edge-run' : ''}`}
              d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
              markerEnd="url(#arrow)"
              onPointerDown={e => {
                e.stopPropagation()
                onSelect({
                  type: 'binding',
                  from: `${b.from.instance}.${b.from.port}`,
                  to: `${b.to.instance}.${b.to.port}`,
                })
              }}
            />
          )
        })}

        {project.instances.map(inst => {
          const pos = inst.ui ?? { x: 40, y: 40 }
          const cap = findCapability(project, inst.capability)
          const selected = selection?.type === 'instance' && selection.id === inst.id
          const connecting = connectFrom?.instance === inst.id
          return (
            <g
              key={inst.id}
              className={`node${selected || connecting ? ' selected' : ''}`}
              transform={`translate(${pos.x} ${pos.y})`}
              onPointerDown={e => startDrag(inst.id, e)}
            >
              <rect className="node-body" width={NODE_W} height={NODE_H} />
              <text className="node-kind" x={12} y={18}>{cap?.kind ?? 'cap'}</text>
              <text className="node-title" x={12} y={38}>{inst.id}</text>
              <text className="node-sub" x={12} y={54}>{capabilityKey(inst.capability)}</text>
              <text className="node-sub" x={12} y={70}>
                {(inst.implementation || 'default').replace(/@1$/, '')}
              </text>

              {(cap?.inputs ?? []).map((port, idx) => (
                <circle
                  key={`in-${port.id}`}
                  className="port"
                  cx={0}
                  cy={36 + idx * 16}
                  r={5}
                  onPointerDown={e => {
                    e.stopPropagation()
                    onPortClick({ instance: inst.id, port: port.id }, false)
                  }}
                >
                  <title>{`in ${port.id}: ${portTypeLabel(port.type)}`}</title>
                </circle>
              ))}
              {(cap?.outputs ?? []).map((port, idx) => (
                <circle
                  key={`out-${port.id}`}
                  className="port out"
                  cx={NODE_W}
                  cy={36 + idx * 16}
                  r={5}
                  onPointerDown={e => {
                    e.stopPropagation()
                    onPortClick({ instance: inst.id, port: port.id }, true)
                  }}
                >
                  <title>{`out ${port.id}: ${portTypeLabel(port.type)}`}</title>
                </circle>
              ))}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
