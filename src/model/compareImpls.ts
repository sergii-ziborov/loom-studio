/**
 * Lightweight side-by-side impl compare (not Gate E benchmarks).
 * Client wall time + server node trace; semantic output fingerprint.
 */

import type { JsonValue, RunResult } from '../types'

export interface ImplCompareRow {
  /** Full implementation id used for this run. */
  implementation: string
  /** Short label for UI. */
  label: string
  ok: boolean
  /** Client wall time for the HTTP run (ms). Includes network + full graph. */
  wall_ms: number
  /** Server-reported duration for the target instance only, if present. */
  node_ms: number | null
  /** Trace implementation reported by server (may match request). */
  ran_as?: string | null
  error?: string
  /** Normalized fingerprint of run outputs for equality. */
  fingerprint: string | null
  /** True if fingerprint matches the first successful row in the same compare. */
  match_ref: boolean | null
}

export interface ImplCompareReport {
  instance_id: string
  capability: string
  rows: ImplCompareRow[]
  /** Fastest ok row by node_ms (fallback wall_ms). */
  fastest: string | null
  /** All ok rows share the same fingerprint. */
  all_match: boolean
  compared_at: number
}

/** Stable semantic fingerprint of playground outputs. */
export function fingerprintOutputs(outputs: Record<string, JsonValue> | undefined | null): string | null {
  if (!outputs) return null
  try {
    // normalizeValue sorts object keys; do not pass a key whitelist to
    // JSON.stringify — that replacer applies recursively and wipes nested fields.
    return JSON.stringify(normalizeValue(outputs as JsonValue))
  } catch {
    return null
  }
}

function normalizeValue(val: JsonValue): unknown {
  if (val === null || typeof val === 'boolean' || typeof val === 'number') return val
  if (typeof val === 'string') {
    // Server may return UTF-8 text for bytes ports — try JSON re-parse.
    const t = val.trim()
    if ((t.startsWith('{') || t.startsWith('[')) && (t.endsWith('}') || t.endsWith(']'))) {
      try {
        return normalizeValue(JSON.parse(t) as JsonValue)
      } catch {
        return val
      }
    }
    return val
  }
  if (Array.isArray(val)) {
    // Bytes often arrive as number[] from serde JSON.
    if (isByteArray(val)) {
      try {
        const text = new TextDecoder().decode(Uint8Array.from(val))
        const t = text.trim()
        if (t.startsWith('{') || t.startsWith('[')) {
          return normalizeValue(JSON.parse(t) as JsonValue)
        }
        return text
      } catch {
        return val
      }
    }
    return val.map(normalizeValue)
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, JsonValue>
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(obj).sort()) {
      out[k] = normalizeValue(obj[k]!)
    }
    return out
  }
  return val
}

function isByteArray(val: unknown): val is number[] {
  return (
    Array.isArray(val) &&
    val.length > 0 &&
    val.every(n => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255)
  )
}

export function shortImplLabel(fullId: string): string {
  return fullId.replace(/@\d+$/, '')
}

export function extractNodeMs(result: RunResult | null | undefined, instanceId: string): number | null {
  const t = result?.traces?.find(tr => tr.instance_id === instanceId)
  if (!t) return null
  return typeof t.duration_ms === 'number' ? t.duration_ms : null
}

export function extractNodeError(result: RunResult | null | undefined, instanceId: string): string | undefined {
  const t = result?.traces?.find(tr => tr.instance_id === instanceId)
  return t?.error ?? undefined
}

export function extractRanAs(result: RunResult | null | undefined, instanceId: string): string | null | undefined {
  return result?.traces?.find(tr => tr.instance_id === instanceId)?.implementation
}

/** Rank ok rows: prefer node_ms, else wall_ms. Returns implementation id of winner. */
export function pickFastest(rows: ImplCompareRow[]): string | null {
  const ok = rows.filter(r => r.ok)
  if (ok.length === 0) return null
  let best = ok[0]!
  for (const r of ok.slice(1)) {
    const a = best.node_ms ?? best.wall_ms
    const b = r.node_ms ?? r.wall_ms
    if (b < a) best = r
  }
  return best.implementation
}

export function annotateMatches(rows: ImplCompareRow[]): ImplCompareRow[] {
  const firstFp = rows.find(r => r.ok && r.fingerprint)?.fingerprint ?? null
  return rows.map(r => ({
    ...r,
    match_ref:
      !r.ok || firstFp === null || r.fingerprint === null
        ? null
        : r.fingerprint === firstFp,
  }))
}

export function buildCompareReport(
  instanceId: string,
  capability: string,
  rows: ImplCompareRow[],
): ImplCompareReport {
  const annotated = annotateMatches(rows)
  const okFps = annotated.filter(r => r.ok && r.fingerprint).map(r => r.fingerprint as string)
  const all_match = okFps.length > 0 && okFps.every(fp => fp === okFps[0])
  return {
    instance_id: instanceId,
    capability,
    rows: annotated,
    fastest: pickFastest(annotated),
    all_match,
    compared_at: Date.now(),
  }
}
