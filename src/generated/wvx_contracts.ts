/**
 * SCHEMA-001 — wire contracts shared with weavatrix-loom IR (hand-synced v0.2).
 * Authoritative types remain Rust (`wvx-ir` / `wvx-types`).
 * Do not invent fields here without updating the Rust IR + JSON Schema.
 */

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

export type LifecycleStatus =
  | 'inventory_only'
  | 'candidate'
  | 'conformant'
  | 'admitted'

export type AxisFact = 'pass' | 'fail' | 'absent' | 'unknown'

/** WVX project document (subset used by Studio). */
export interface WvxProject {
  schema_version: string
  id: string
  name: string
  entrypoint?: string | null
  /** Monotonic revision for GraphPatch base checks (PATCH-001). */
  revision?: number
  instances: unknown[]
  bindings: unknown[]
  capabilities: unknown[]
  metadata?: Record<string, string>
}

export interface GraphPatchWire {
  ops: unknown[]
  rationale?: string
  unresolved?: string[]
  /** Must match project.revision when set. */
  base_revision?: number | null
  patch_id?: string | null
}

export interface SdkEmitWire {
  crate_name: string
  crate_path?: string | null
  template: string
}
