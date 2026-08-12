import { describe, expect, it } from 'vitest'
import {
  canSpliceOnEdge,
  insertCapabilityOnEdge,
  midpointPosition,
} from './insertOnEdge'
import type { Capability, Project } from '../types'

const parseCap: Capability = {
  id: 'data.json.parse',
  version: '1',
  kind: 'transform',
  inputs: [{ id: 'bytes', type: 'bytes', required: true }],
  outputs: [{ id: 'value', type: 'json_value', required: true }],
  errors: [],
  effects: [],
}

const pathSetCap: Capability = {
  id: 'data.json.path_set',
  version: '1',
  kind: 'transform',
  inputs: [{ id: 'value', type: 'json_value', required: true }],
  outputs: [{ id: 'value', type: 'json_value', required: true }],
  errors: [],
  effects: [],
}

const serializeCap: Capability = {
  id: 'data.json.serialize',
  version: '1',
  kind: 'transform',
  inputs: [{ id: 'value', type: 'json_value', required: true }],
  outputs: [{ id: 'bytes', type: 'bytes', required: true }],
  errors: [],
  effects: [],
}

function baseProject(): Project {
  return {
    schema_version: 'wvx.project.v0.1',
    id: 'test-edge',
    name: 'test',
    capabilities: [parseCap, serializeCap],
    instances: [
      {
        id: 'parse',
        capability: { id: 'data.json.parse', version: '1' },
        implementation: null,
        config: {},
        ui: { x: 0, y: 0 },
      },
      {
        id: 'serialize',
        capability: { id: 'data.json.serialize', version: '1' },
        implementation: null,
        config: {},
        ui: { x: 400, y: 0 },
      },
    ],
    bindings: [
      {
        from: { instance: 'parse', port: 'value' },
        to: { instance: 'serialize', port: 'value' },
      },
    ],
    entrypoint: 'parse',
  }
}

describe('canSpliceOnEdge', () => {
  it('allows path_set between parse.value and serialize.value', () => {
    const p = baseProject()
    // path_set not yet in capabilities list — canSplice only needs edge endpoint caps
    const r = canSpliceOnEdge(p, pathSetCap, {
      from: { instance: 'parse', port: 'value' },
      to: { instance: 'serialize', port: 'value' },
    })
    expect(r.ok).toBe(true)
    expect(r.inPortId).toBe('value')
    expect(r.outPortId).toBe('value')
  })

  it('rejects parse inserted on value→value edge (needs bytes in)', () => {
    const p = baseProject()
    const r = canSpliceOnEdge(p, parseCap, {
      from: { instance: 'parse', port: 'value' },
      to: { instance: 'serialize', port: 'value' },
    })
    expect(r.ok).toBe(false)
  })
})

describe('insertCapabilityOnEdge', () => {
  it('splices path_set and rewires bindings', () => {
    const p = baseProject()
    const result = insertCapabilityOnEdge(
      p,
      pathSetCap,
      {
        from: { instance: 'parse', port: 'value' },
        to: { instance: 'serialize', port: 'value' },
      },
      { x: 200, y: 0 },
    )
    expect(result.spliced).toBe(true)
    expect(result.project.instances.some(i => i.id === result.instanceId)).toBe(true)
    // original edge gone
    expect(
      result.project.bindings.some(
        b =>
          b.from.instance === 'parse' &&
          b.from.port === 'value' &&
          b.to.instance === 'serialize' &&
          b.to.port === 'value',
      ),
    ).toBe(false)
    // two new edges
    expect(
      result.project.bindings.some(
        b => b.from.instance === 'parse' && b.to.instance === result.instanceId,
      ),
    ).toBe(true)
    expect(
      result.project.bindings.some(
        b => b.from.instance === result.instanceId && b.to.instance === 'serialize',
      ),
    ).toBe(true)
    // capability registered
    expect(
      result.project.capabilities.some(c => c.id === 'data.json.path_set'),
    ).toBe(true)
  })

  it('places without splice when incompatible', () => {
    const p = baseProject()
    const result = insertCapabilityOnEdge(
      p,
      parseCap,
      {
        from: { instance: 'parse', port: 'value' },
        to: { instance: 'serialize', port: 'value' },
      },
      { x: 200, y: 40 },
    )
    expect(result.spliced).toBe(false)
    // original edge kept
    expect(result.project.bindings).toHaveLength(1)
    expect(result.project.instances).toHaveLength(3)
  })
})

describe('midpointPosition', () => {
  it('averages two points', () => {
    expect(midpointPosition({ x: 0, y: 0 }, { x: 100, y: 50 }, { x: 1, y: 1 })).toEqual({
      x: 50,
      y: 25,
    })
  })
})
