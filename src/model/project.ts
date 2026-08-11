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

export function layoutFallback(index: number): UiPosition {
  const col = index % 4
  const row = Math.floor(index / 4)
  return { x: 48 + col * 240, y: 48 + row * 140 }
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
  const inT = cap.inputs.map(p => `${p.id}`).join(', ')
  const outT = cap.outputs.map(p => `${p.id}`).join(', ')
  return `${inT || '∅'} → ${outT || '∅'}`
}
