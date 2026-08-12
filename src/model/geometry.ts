/** Canvas geometry for WVX nodes with typed side ports. */

export const NODE_W = 228
export const NODE_MIN_H = 118
export const PORT_R = 6
/** Leave room for kind + title + capability lines so port labels don't collide. */
export const PORT_START_Y = 74
export const PORT_GAP = 22
export const PORT_LABEL_PAD = 10
export const NODE_RX = 14
export const NODE_ACCENT_W = 5
/** Horizontal padding for text inside the card (past accent strip). */
export const NODE_TEXT_X = 16
export const NODE_TEXT_MAX_CHARS = 28

/** Ellipsize long monospaced labels so they stay inside the card. */
export function truncateLabel(text: string, max = NODE_TEXT_MAX_CHARS): string {
  const t = text.trim()
  if (t.length <= max) return t
  if (max <= 1) return '…'
  return `${t.slice(0, max - 1)}…`
}

export interface Point {
  x: number
  y: number
}

export function nodeHeight(inputCount: number, outputCount: number): number {
  const ports = Math.max(inputCount, outputCount, 1)
  // Extra space under last port for implementation line.
  return Math.max(NODE_MIN_H, PORT_START_Y + ports * PORT_GAP + 28)
}

export function portY(index: number): number {
  return PORT_START_Y + Math.max(0, index) * PORT_GAP
}

export interface EdgePath {
  d: string
  /** Midpoint for optional label */
  label: Point
  /** Shortened end point (arrow tip sits here) */
  end: Point
}

/**
 * Cubic edge from an output port (right side) to an input port (left side).
 * Shortens the end so the marker sits just outside the target port.
 *
 * @param labelLift  pixels above the curve midpoint for the port label
 * @param labelIndex optional index to stagger parallel-edge labels
 */
export function bindingPath(
  from: Point,
  to: Point,
  arrowPad = PORT_R + 4,
  labelLift = 16,
  labelIndex = 0,
): EdgePath {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dist = Math.hypot(dx, dy) || 1
  // Prefer a roomier bend so labels sit in clear air above the stroke.
  const bend = Math.max(56, Math.min(200, dist * 0.42))

  // Approach target from the left (inputs are on the left edge).
  const end: Point = {
    x: to.x - arrowPad,
    y: to.y,
  }
  const start: Point = {
    x: from.x + 2,
    y: from.y,
  }

  const c1: Point = { x: start.x + bend, y: start.y }
  const c2: Point = { x: end.x - bend, y: end.y }

  const midT = 0.5
  const mt = 1 - midT
  const midX =
    mt ** 3 * start.x
    + 3 * mt ** 2 * midT * c1.x
    + 3 * mt * midT ** 2 * c2.x
    + midT ** 3 * end.x
  const midY =
    mt ** 3 * start.y
    + 3 * mt ** 2 * midT * c1.y
    + 3 * mt * midT ** 2 * c2.y
    + midT ** 3 * end.y

  // Stagger stacked edges so "bytes → bytes" / "value → value" don't collide.
  const stagger = (labelIndex % 3) * 11
  const side = labelIndex % 2 === 0 ? -1 : 1
  const label: Point = {
    x: midX,
    y: midY - labelLift - stagger + (Math.abs(dy) > 40 ? side * 6 : 0),
  }

  return {
    d: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`,
    label,
    end,
  }
}

export function ghostPath(from: Point, to: Point): string {
  const dx = to.x - from.x
  const bend = Math.max(40, Math.min(140, Math.abs(dx) * 0.5 + 40))
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`
}

/** Distance from point P to segment AB (for drop-on-edge hit tests). */
export function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const len2 = abx * abx + aby * aby
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y)
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2
  t = Math.max(0, Math.min(1, t))
  const cx = a.x + t * abx
  const cy = a.y + t * aby
  return Math.hypot(p.x - cx, p.y - cy)
}

/** Hit threshold in SVG units for considering a drop “on” an edge. */
export const EDGE_DROP_HIT_PX = 28

