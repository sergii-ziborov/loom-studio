import { describe, expect, it } from 'vitest'
import { capabilityFamily } from '../components/LibraryPanel'

describe('capabilityFamily', () => {
  it('uses parent namespace for dotted ids', () => {
    expect(capabilityFamily('data.json.parse')).toBe('data.json')
    expect(capabilityFamily('data.json.path_set')).toBe('data.json')
    expect(capabilityFamily('io.input.bytes')).toBe('io.input')
  })

  it('handles short ids', () => {
    expect(capabilityFamily('solo')).toBe('solo')
    expect(capabilityFamily('a.b')).toBe('a')
  })
})
