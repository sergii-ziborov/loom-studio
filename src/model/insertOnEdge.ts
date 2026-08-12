/**
 * Drop-on-edge: insert a capability on a binding and rewire when types allow.
 * Pure graph ops — no HTTP.
 */

import { firstCompatibleInput, firstCompatibleOutput } from './typesCompat'
import {
  addInstanceFromCapability,
  connect,
  disconnect,
  findCapability,
} from './project'
import type { Binding, Capability, PortPath, Project, UiPosition } from '../types'
import { capabilityKey } from '../types'

export interface InsertOnEdgeResult {
  project: Project
  instanceId: string
  /** Old edge removed and both new edges created. */
  spliced: boolean
  boundIn: PortPath | null
  boundOut: PortPath | null
  message: string
}

export interface EdgePorts {
  from: PortPath
  to: PortPath
}

/** True if the capability can fully splice between the two edge port types. */
export function canSpliceOnEdge(
  project: Project,
  capability: Capability,
  edge: EdgePorts,
): { ok: boolean; inPortId?: string; outPortId?: string; reason?: string } {
  const fromInst = project.instances.find(i => i.id === edge.from.instance)
  const toInst = project.instances.find(i => i.id === edge.to.instance)
  if (!fromInst || !toInst) {
    return { ok: false, reason: 'edge endpoints missing' }
  }
  const fromCap = findCapability(project, fromInst.capability)
  const toCap = findCapability(project, toInst.capability)
  const outSpec = fromCap?.outputs.find(p => p.id === edge.from.port)
  const inSpec = toCap?.inputs.find(p => p.id === edge.to.port)
  if (!outSpec || !inSpec) {
    return { ok: false, reason: 'edge ports missing on capabilities' }
  }

  const inPort = firstCompatibleInput(capability, outSpec.type)
  const outPort = firstCompatibleOutput(capability, inSpec.type)
  if (!inPort || !outPort) {
    return {
      ok: false,
      inPortId: inPort?.id,
      outPortId: outPort?.id,
      reason: !inPort
        ? `no input compatible with ${edge.from.port}`
        : `no output compatible with ${edge.to.port}`,
    }
  }
  return { ok: true, inPortId: inPort.id, outPortId: outPort.id }
}

/**
 * Insert `capability` on `edge`. When types allow a full splice, removes the
 * original binding and creates from→new and new→to. Otherwise places the node
 * without rewiring (caller can still treat as plain drop).
 */
export function insertCapabilityOnEdge(
  project: Project,
  capability: Capability,
  edge: EdgePorts,
  position: UiPosition,
): InsertOnEdgeResult {
  const splice = canSpliceOnEdge(project, capability, edge)
  const { project: withInst, instance } = addInstanceFromCapability(
    project,
    capability,
    position,
  )
  let next = withInst

  if (!splice.ok || !splice.inPortId || !splice.outPortId) {
    return {
      project: next,
      instanceId: instance.id,
      spliced: false,
      boundIn: null,
      boundOut: null,
      message: `Added ${instance.id} near edge (no splice: ${splice.reason ?? 'incompatible'})`,
    }
  }

  next = disconnect(next, edge.from, edge.to)
  const boundIn: PortPath = { instance: instance.id, port: splice.inPortId }
  const boundOut: PortPath = { instance: instance.id, port: splice.outPortId }
  next = connect(next, edge.from, boundIn)
  next = connect(next, boundOut, edge.to)

  return {
    project: next,
    instanceId: instance.id,
    spliced: true,
    boundIn,
    boundOut,
    message:
      `Inserted ${instance.id} on edge · ` +
      `${edge.from.instance}.${edge.from.port} → ${instance.id}.${splice.inPortId} → ` +
      `${instance.id}.${splice.outPortId} → ${edge.to.instance}.${edge.to.port}`,
  }
}

export function bindingKey(b: Binding | EdgePorts): string {
  return `${b.from.instance}.${b.from.port}->${b.to.instance}.${b.to.port}`
}

export function edgeLabel(edge: EdgePorts): string {
  return `${edge.from.instance}.${edge.from.port} → ${edge.to.instance}.${edge.to.port}`
}

/** Midpoint between two UI positions (for placing the inserted node). */
export function midpointPosition(
  a: UiPosition | undefined | null,
  b: UiPosition | undefined | null,
  fallback: UiPosition,
): UiPosition {
  if (a && b) {
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    }
  }
  return fallback
}

export function describeSpliceHint(
  project: Project,
  capability: Capability,
  edge: EdgePorts,
): string {
  const r = canSpliceOnEdge(project, capability, edge)
  if (r.ok) {
    return `Drop to insert ${capabilityKey(capability)} on ${edgeLabel(edge)}`
  }
  return `Drop near edge — ${r.reason ?? 'cannot splice'}`
}
