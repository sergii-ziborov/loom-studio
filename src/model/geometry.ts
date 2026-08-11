/** Canvas geometry for WVX nodes with typed side ports. */

export const NODE_W = 220
export const NODE_MIN_H = 96
export const PORT_R = 6
export const PORT_START_Y = 40
export const PORT_GAP = 18
export const PORT_LABEL_PAD = 10

export interface Point {
  x: number
  y: number
}

export function nodeHeight(inputCount: number, outputCount: number): number {
  const ports = Math.max(inputCount, outputCount, 1)
  return Math.max(NODE_MIN_H, PORT_START_Y + ports * PORT_GAP + 16)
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
 */
export function bindingPath(
  from: Point,
  to: Point,
  arrowPad = PORT_R + 4,
): EdgePath {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dist = Math.hypot(dx, dy) || 1
  const bend = Math.max(40, Math.min(160, dist * 0.45))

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
  const label: Point = {
    x:
      mt ** 3 * start.x
      + 3 * mt ** 2 * midT * c1.x
      + 3 * mt * midT ** 2 * c2.x
      + midT ** 3 * end.x,
    y:
      mt ** 3 * start.y
      + 3 * mt ** 2 * midT * c1.y
      + 3 * mt * midT ** 2 * c2.y
      + midT ** 3 * end.y,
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
