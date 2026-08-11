import { describe, expect, it } from 'vitest'
import { firstCompatibleInput, typeKey, typesCompatible } from './typesCompat'
import type { Capability } from '../types'

describe('typesCompat', () => {
  it('normalizes json_value and json.value', () => {
    expect(typeKey('json_value')).toBe('json.value')
    expect(typeKey('json.value')).toBe('json.value')
    expect(typesCompatible('json_value', 'json.value')).toBe(true)
    expect(typesCompatible('bytes', 'json_value')).toBe(false)
  })

  it('finds first compatible input', () => {
    const cap: Capability = {
      id: 'data.json.parse',
      version: '1',
      kind: 'transform',
      inputs: [{ id: 'bytes', type: 'bytes', required: true }],
      outputs: [{ id: 'value', type: 'json_value', required: true }],
    }
    expect(firstCompatibleInput(cap, 'bytes')?.id).toBe('bytes')
    expect(firstCompatibleInput(cap, 'json_value')).toBeUndefined()
  })
})
