import type { Capability, PortSpec } from '../types'

/** Normalize wire/display type tags for comparison (`json_value` ≡ `json.value`). */
export function typeKey(t: unknown): string {
  if (typeof t === 'string') return t.toLowerCase().replace(/_/g, '.')
  if (t && typeof t === 'object') {
    const o = t as Record<string, unknown>
    if ('Named' in o) return String(o.Named).toLowerCase().replace(/_/g, '.')
    const keys = Object.keys(o)
    if (keys.length === 1) return keys[0].toLowerCase().replace(/_/g, '.')
  }
  return JSON.stringify(t)
}

export function typesCompatible(a: unknown, b: unknown): boolean {
  return typeKey(a) === typeKey(b)
}

export function firstCompatibleInput(
  capability: Capability,
  outputType: unknown,
): PortSpec | undefined {
  return capability.inputs.find(p => typesCompatible(p.type, outputType))
}

export function firstCompatibleOutput(
  capability: Capability,
  inputType: unknown,
): PortSpec | undefined {
  return capability.outputs.find(p => typesCompatible(p.type, inputType))
}
