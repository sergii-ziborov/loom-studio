import type { Capability, CapabilityRef, Instance, PortPath, Project, UiPosition } from '../types'
import { capabilityKey } from '../types'

export function findCapability(project: Project, ref: CapabilityRef): Capability | undefined {
  return project.capabilities.find(c => c.id === ref.id && c.version === ref.version)
}

export function setInstancePosition(project: Project, id: string, position: UiPosition): Project {
  return {
    ...project,
    instances: project.instances.map(i => (i.id === id ? { ...i, ui: position } : i)),
  }
}

export function selectImplementation(
  project: Project,
  instanceId: string,
  implementation: string | null,
): Project {
  return {
    ...project,
    instances: project.instances.map(i =>
      i.id === instanceId ? { ...i, implementation } : i,
    ),
  }
}

export function updateInstanceConfig(
  project: Project,
  instanceId: string,
  config: Instance['config'],
): Project {
  return {
    ...project,
    instances: project.instances.map(i => (i.id === instanceId ? { ...i, config } : i)),
  }
}

function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

export function addInstanceFromCapability(
  project: Project,
  capability: Capability,
  position: UiPosition,
  implementation?: string | null,
): { project: Project; instance: Instance } {
  const taken = new Set(project.instances.map(i => i.id))
  const base = capability.id.split('.').pop() || 'node'
  const id = uniqueId(base, taken)
  const instance: Instance = {
    id,
    capability: { id: capability.id, version: capability.version },
    implementation: implementation ?? null,
    config: {},
    ui: position,
  }
  const hasCap = !!findCapability(project, instance.capability)
  return {
    project: {
      ...project,
      capabilities: hasCap ? project.capabilities : [...project.capabilities, capability],
      instances: [...project.instances, instance],
    },
    instance,
  }
}

export function removeInstance(project: Project, instanceId: string): Project {
  return {
    ...project,
    instances: project.instances.filter(i => i.id !== instanceId),
    bindings: project.bindings.filter(
      b => b.from.instance !== instanceId && b.to.instance !== instanceId,
    ),
    entrypoint: project.entrypoint === instanceId ? null : project.entrypoint,
  }
}

export function connect(
  project: Project,
  from: PortPath,
  to: PortPath,
): Project {
  if (from.instance === to.instance && from.port === to.port) return project
  if (project.bindings.some(b =>
    b.from.instance === from.instance && b.from.port === from.port
    && b.to.instance === to.instance && b.to.port === to.port
  )) {
    return project
  }
  return {
    ...project,
    bindings: [...project.bindings, { from, to }],
  }
}

export function disconnect(project: Project, from: PortPath, to: PortPath): Project {
  return {
    ...project,
    bindings: project.bindings.filter(b =>
      !(b.from.instance === from.instance && b.from.port === from.port
        && b.to.instance === to.instance && b.to.port === to.port),
    ),
  }
}

/** Horizontal step between layout layers (node width ~228 + generous edge gap). */
export const LAYOUT_LAYER_DX = 380
/** Vertical step between rows in the same layer (node min height ~118 + label air). */
export const LAYOUT_ROW_DY = 210
export const LAYOUT_ORIGIN_X = 56
export const LAYOUT_ORIGIN_Y = 72

export function layoutFallback(index: number): UiPosition {
  const col = index % 4
  const row = Math.floor(index / 4)
  return {
    x: LAYOUT_ORIGIN_X + col * LAYOUT_LAYER_DX,
    y: LAYOUT_ORIGIN_Y + row * LAYOUT_ROW_DY,
  }
}

/** Simple left-to-right layered layout from bindings (Kahn). */
export function autoLayout(project: Project): Project {
  const ids = project.instances.map(i => i.id)
  const indeg = new Map(ids.map(id => [id, 0]))
  const out = new Map(ids.map(id => [id, [] as string[]]))
  for (const b of project.bindings) {
    if (b.from.instance === b.to.instance) continue
    if (!indeg.has(b.from.instance) || !indeg.has(b.to.instance)) continue
    out.get(b.from.instance)!.push(b.to.instance)
    indeg.set(b.to.instance, (indeg.get(b.to.instance) ?? 0) + 1)
  }
  const q = ids.filter(id => (indeg.get(id) ?? 0) === 0).sort()
  const order: string[] = []
  const layer = new Map<string, number>()
  for (const id of q) layer.set(id, 0)
  while (q.length) {
    const id = q.shift()!
    order.push(id)
    const L = layer.get(id) ?? 0
    for (const n of (out.get(id) ?? []).sort()) {
      layer.set(n, Math.max(layer.get(n) ?? 0, L + 1))
      indeg.set(n, (indeg.get(n) ?? 1) - 1)
      if (indeg.get(n) === 0) q.push(n)
    }
  }
  for (const id of ids) {
    if (!order.includes(id)) {
      order.push(id)
      layer.set(id, 0)
    }
  }
  const byLayer = new Map<number, string[]>()
  for (const id of order) {
    const L = layer.get(id) ?? 0
    if (!byLayer.has(L)) byLayer.set(L, [])
    byLayer.get(L)!.push(id)
  }
  // Center rows within each layer around the canvas vertical band so multi-row
  // stacks don't look crushed against the top.
  const positions = new Map<string, UiPosition>()
  for (const [L, list] of [...byLayer.entries()].sort((a, b) => a[0] - b[0])) {
    const n = list.length
    list.forEach((id, row) => {
      // Slight vertical stagger so parallel edge labels don't sit on one line.
      const stagger = (row % 2 === 1 ? 18 : 0)
      positions.set(id, {
        x: LAYOUT_ORIGIN_X + L * LAYOUT_LAYER_DX,
        y: LAYOUT_ORIGIN_Y + row * LAYOUT_ROW_DY + stagger,
      })
      void n
    })
  }
  return {
    ...project,
    instances: project.instances.map(i => ({
      ...i,
      ui: positions.get(i.id) ?? i.ui ?? layoutFallback(0),
    })),
  }
}

export function ensurePositions(project: Project): Project {
  return {
    ...project,
    instances: project.instances.map((inst, i) => ({
      ...inst,
      ui: inst.ui ?? layoutFallback(i),
    })),
  }
}

export function describeInstance(project: Project, instance: Instance): string {
  const cap = findCapability(project, instance.capability)
  if (!cap) return capabilityKey(instance.capability)
  const inT = cap.inputs.map(p => p.id).join(', ') || '∅'
  const outT = cap.outputs.map(p => p.id).join(', ') || '∅'
  return `${inT} → ${outT}`
}

/** Longer human blurb for the Inspector description card. */
export function describeCapabilityRole(project: Project, instance: Instance): string {
  const cap = findCapability(project, instance.capability)
  if (!cap) {
    return `Instance "${instance.id}" references ${capabilityKey(instance.capability)}.`
  }
  const kind = cap.kind || 'capability'
  return `${kind} node “${instance.id}” implements ${cap.id}@${cap.version}.`
}
