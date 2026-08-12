import { describe, expect, it } from 'vitest'
import {
  annotateMatches,
  buildCompareReport,
  fingerprintOutputs,
  pickFastest,
  shortImplLabel,
  type ImplCompareRow,
} from './compareImpls'

describe('fingerprintOutputs', () => {
  it('treats JSON bytes arrays as semantic JSON', () => {
    const text = '{"hello":"world","tag":"loom"}'
    const bytes = [...new TextEncoder().encode(text)]
    const a = fingerprintOutputs({ 'serialize.bytes': bytes as unknown as never })
    const b = fingerprintOutputs({
      'serialize.bytes': [...new TextEncoder().encode('{"tag":"loom","hello":"world"}')] as unknown as never,
    })
    // Key order in object after JSON.parse is insertion order — different strings
    // but we normalize nested objects by sorting keys in normalizeValue for objects.
    // Top-level parse of JSON object preserves key order in JSON.stringify of the value...
    // Our normalizeValue for objects sorts keys, so fingerprints should match.
    expect(a).toBe(b)
  })

  it('differs when tag changes', () => {
    const a = fingerprintOutputs({
      'serialize.bytes': [...new TextEncoder().encode('{"hello":"world","tag":"loom"}')] as unknown as never,
    })
    const b = fingerprintOutputs({
      'serialize.bytes': [...new TextEncoder().encode('{"hello":"world","tag":"other"}')] as unknown as never,
    })
    expect(a).not.toBe(b)
  })
})

describe('pickFastest / annotateMatches', () => {
  const base = (partial: Partial<ImplCompareRow> & Pick<ImplCompareRow, 'implementation'>): ImplCompareRow => ({
    label: partial.implementation,
    ok: true,
    wall_ms: 10,
    node_ms: 1,
    fingerprint: 'fp',
    match_ref: null,
    ...partial,
  })

  it('picks lowest node_ms', () => {
    const rows = [
      base({ implementation: 'a', node_ms: 0.5, wall_ms: 20 }),
      base({ implementation: 'b', node_ms: 0.1, wall_ms: 30 }),
      base({ implementation: 'c', node_ms: 0.2, wall_ms: 5 }),
    ]
    expect(pickFastest(rows)).toBe('b')
  })

  it('annotates match against first ok fingerprint', () => {
    const rows = annotateMatches([
      base({ implementation: 'a', fingerprint: 'x' }),
      base({ implementation: 'b', fingerprint: 'x' }),
      base({ implementation: 'c', fingerprint: 'y', ok: true }),
      base({ implementation: 'd', ok: false, fingerprint: null }),
    ])
    expect(rows[0]!.match_ref).toBe(true)
    expect(rows[1]!.match_ref).toBe(true)
    expect(rows[2]!.match_ref).toBe(false)
    expect(rows[3]!.match_ref).toBe(null)
  })

  it('buildCompareReport all_match', () => {
    const report = buildCompareReport('parse', 'data.json.parse@1', [
      base({ implementation: 'a', fingerprint: 'same' }),
      base({ implementation: 'b', fingerprint: 'same' }),
    ])
    expect(report.all_match).toBe(true)
    expect(report.fastest).toBeTruthy()
  })

  it('shortImplLabel strips version', () => {
    expect(shortImplLabel('serde-json.parse-owned@1')).toBe('serde-json.parse-owned')
  })
})
