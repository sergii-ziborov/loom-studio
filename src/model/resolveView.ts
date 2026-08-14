import type { ResolveDecision, ResolvePolicyPreset } from '../api/client'

/** Human labels for resolve policy presets (Inspector). */
export function policyPresetLabel(preset: ResolvePolicyPreset): string {
  switch (preset) {
    case 'release':
      return 'Release (verified · no candidates)'
    case 'dev':
    default:
      return 'Dev (allow candidates)'
  }
}

export function policyPresetHint(preset: ResolvePolicyPreset): string {
  switch (preset) {
    case 'release':
      return 'require_conformance_pass + build + license + verified artifact; candidates rejected'
    case 'dev':
    default:
      return 'default policy — candidates allowed; conformance preferred in ranking'
  }
}

/** Compact one-line summary for status chips / toasts. */
export function summarizeResolve(d: ResolveDecision | null | undefined): string {
  if (!d) return 'no decision'
  if (d.chosen) {
    return `chosen ${d.chosen} · rank ${d.ranked?.length ?? 0} · reject ${d.rejected?.length ?? 0}`
  }
  return `no survivor · reject ${d.rejected?.length ?? 0} · policy ${d.policy_id || '?'}`
}

/** Whether active instance impl matches resolver choice. */
export function resolveMatchesActive(
  decision: ResolveDecision | null | undefined,
  activeImpl: string | null | undefined,
): boolean {
  if (!decision?.chosen || !activeImpl) return false
  return decision.chosen === activeImpl
}
