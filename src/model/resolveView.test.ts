import { describe, expect, it } from 'vitest'
import type { ResolveDecision } from '../api/client'
import {
  policyPresetLabel,
  resolveMatchesActive,
  summarizeResolve,
} from './resolveView'

const sample: ResolveDecision = {
  capability_key: 'data.json.parse@1',
  policy_id: 'default',
  profile_id: 'default',
  chosen: 'serde-json.parse-owned@1',
  ranked: ['serde-json.parse-owned@1', 'json-crate.parse@1'],
  explanation: ['resolve capability'],
  rejected: [{ implementation_id: 'x@1', reason: 'candidate blocked' }],
}

describe('resolveView', () => {
  it('labels presets', () => {
    expect(policyPresetLabel('dev')).toMatch(/Dev/i)
    expect(policyPresetLabel('release')).toMatch(/Release/i)
  })

  it('summarizes chosen and empty', () => {
    expect(summarizeResolve(sample)).toContain('serde-json.parse-owned@1')
    expect(summarizeResolve({ ...sample, chosen: null, ranked: [] })).toMatch(
      /no survivor/i,
    )
    expect(summarizeResolve(null)).toBe('no decision')
  })

  it('matches active impl', () => {
    expect(resolveMatchesActive(sample, 'serde-json.parse-owned@1')).toBe(true)
    expect(resolveMatchesActive(sample, 'other@1')).toBe(false)
    expect(resolveMatchesActive(sample, null)).toBe(false)
  })
})
