export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

export interface TypeRef {
  // wire form is a string tag or nested object from serde; we treat ports loosely in UI
  [key: string]: unknown
}

export interface PortSpec {
  id: string
  type: string | TypeRef
  required?: boolean
}

export interface Capability {
  id: string
  version: string
  kind: string
  inputs: PortSpec[]
  outputs: PortSpec[]
  errors?: string[]
  effects?: string[]
}

export interface CapabilityRef {
  id: string
  version: string
}

export interface UiPosition {
  x: number
  y: number
}

export interface Instance {
  id: string
  capability: CapabilityRef
  implementation?: string | null
  config: Record<string, JsonValue>
  ui?: UiPosition | null
}

export interface PortPath {
  instance: string
  port: string
}

export interface Binding {
  from: PortPath
  to: PortPath
}

export interface Project {
  schema_version: string
  id: string
  name: string
  entrypoint?: string | null
  /** Monotonic revision for GraphPatch base checks (PATCH-001). */
  revision?: number
  instances: Instance[]
  bindings: Binding[]
  capabilities: Capability[]
  metadata?: Record<string, string>
}

export interface BusResponse<T> {
  protocol_version: string
  ok: boolean
  data?: T
  diagnostics?: string[]
}

export interface Diagnostic {
  code: string
  severity: string
  message: string
  path?: string | null
}

export interface ValidationReport {
  diagnostics: Diagnostic[]
}

export interface NodeTrace {
  instance_id: string
  capability: string
  implementation?: string | null
  duration_ms: number
  error?: string | null
}

export interface RunResult {
  traces: NodeTrace[]
  outputs: Record<string, JsonValue>
}

export interface CapabilityHit {
  key: string
  id: string
  version: string
  kind: string
  implementation_count: number
}

/** Discrete evidence axis values (ADR-0008). */
export type AxisFact = 'pass' | 'fail' | 'absent' | 'unknown' | string

/** Lifecycle chip — not a readiness percentage. */
export type LifecycleStatus =
  | 'inventory_only'
  | 'candidate'
  | 'conformant'
  | 'admitted'
  | string

export interface ImplementationHit {
  full_id: string
  capability: string
  source_kind: string
  package: string
  adapter?: string | null
  /** inventory_only | candidate | conformant | admitted */
  status?: LifecycleStatus
  /** build / conformance / benchmark / license / security → pass|fail|absent|unknown */
  evidence?: Record<string, AxisFact>
  notes?: string | null
}

export interface RegistrySummary {
  root: string
  capabilities: number
  implementations: number
}

export interface GeneratedFile {
  relative_path: string
  contents: string
}

export interface GeneratedWorkspace {
  files: GeneratedFile[]
  package_name: string
}

export type Selection =
  | { type: 'instance'; id: string }
  | { type: 'binding'; from: string; to: string }
  | null

export function capabilityKey(cap: CapabilityRef): string {
  return `${cap.id}@${cap.version}`
}

export function portTypeLabel(type: PortSpec['type']): string {
  if (typeof type === 'string') return type
  if (type && typeof type === 'object' && 'Named' in type) return String((type as { Named: string }).Named)
  return JSON.stringify(type)
}
