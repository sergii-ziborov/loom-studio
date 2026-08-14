import type {
  BusResponse,
  CapabilityHit,
  GeneratedWorkspace,
  ImplementationHit,
  Project,
  RegistrySummary,
  RunResult,
  ValidationReport,
} from '../types'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** Session token for loom-server (SEC-001). Bootstrap from /api/v1/auth/bootstrap. */
let sessionToken: string | null =
  (typeof localStorage !== 'undefined' && localStorage.getItem('loom-studio.wvxToken')) ||
  null

export function getSessionToken(): string | null {
  return sessionToken
}

export function setSessionToken(token: string | null) {
  sessionToken = token
  try {
    if (token) localStorage.setItem('loom-studio.wvxToken', token)
    else localStorage.removeItem('loom-studio.wvxToken')
  } catch {
    /* ignore */
  }
}

export async function bootstrapSession(): Promise<string | null> {
  try {
    const res = await fetch('/api/v1/auth/bootstrap', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
    if (!res.ok) return sessionToken
    const body = (await res.json()) as { token?: string }
    if (body.token) setSessionToken(body.token)
    return sessionToken
  } catch {
    return sessionToken
  }
}

function authHeaders(extra?: HeadersInit): HeadersInit {
  const h: Record<string, string> = {
    Accept: 'application/json',
  }
  if (extra) {
    const e = new Headers(extra)
    e.forEach((v, k) => {
      h[k] = v
    })
  }
  if (sessionToken) h['X-WVX-Token'] = sessionToken
  return h
}

/**
 * Authenticated fetch for loom-server. On 401 (e.g. server restarted with a new
 * process token) re-bootstrap once and retry — required for alpha UX.
 */
async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  if (!sessionToken) await bootstrapSession()
  const once = (): RequestInit => ({
    ...init,
    headers: authHeaders(init.headers),
    cache: init.cache ?? 'no-store',
  })
  let res = await fetch(input, once())
  if (res.status === 401) {
    setSessionToken(null)
    await bootstrapSession()
    res = await fetch(input, once())
  }
  return res
}

async function parseJson<T>(response: Response): Promise<T> {
  const text = await response.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
  }
  if (!response.ok) {
    const body = (parsed && typeof parsed === 'object' ? parsed : {}) as {
      diagnostics?: string[]
      message?: string
      error?: string
    }
    const msg =
      (Array.isArray(body.diagnostics) && body.diagnostics.length
        ? body.diagnostics.join('; ')
        : null) ||
      body.message ||
      body.error ||
      (text && text.length < 800 ? text : null) ||
      `${response.status} ${response.statusText}`
    throw new ApiError(msg, response.status)
  }
  // Bus may return HTTP 200 with ok:false for some soft failures — surface as error
  // only when the caller expects data and diagnostics are present.
  if (parsed && typeof parsed === 'object' && 'ok' in parsed) {
    const bus = parsed as { ok: boolean; diagnostics?: string[]; data?: T }
    if (bus.ok === false && !bus.data) {
      const msg = bus.diagnostics?.join('; ') || 'request failed'
      throw new ApiError(msg, response.status)
    }
  }
  return (parsed ?? JSON.parse(text)) as T
}

export async function health(signal?: AbortSignal): Promise<boolean> {
  try {
    // Always refresh token on health poll so a restarted loom-server recovers.
    await bootstrapSession()
    const res = await fetch('/health', { signal, cache: 'no-store' })
    if (!res.ok) return false
    const body = await res.json().catch(() => null) as { ok?: boolean } | null
    return body?.ok === true
  } catch {
    return false
  }
}

export async function validateProject(project: Project): Promise<BusResponse<ValidationReport>> {
  const res = await apiFetch('/api/v1/project/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project }),
  })
  return parseJson(res)
}

export async function runProject(
  project: Project,
  inputJson: string,
  impls: Record<string, string> = {},
): Promise<BusResponse<RunResult>> {
  const res = await apiFetch('/api/v1/project/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project, input_json: inputJson, impls }),
  })
  return parseJson(res)
}

export async function exportRust(
  project: Project,
  impls: Record<string, string> = {},
): Promise<BusResponse<GeneratedWorkspace>> {
  const res = await apiFetch('/api/v1/project/export-rust', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project, impls }),
  })
  return parseJson(res)
}

export async function registrySummary(): Promise<BusResponse<RegistrySummary>> {
  const res = await apiFetch('/api/v1/registry/summary')
  return parseJson(res)
}

export async function registrySearch(q: string): Promise<BusResponse<CapabilityHit[]>> {
  const res = await apiFetch(`/api/v1/registry/search?q=${encodeURIComponent(q)}`)
  return parseJson(res)
}

export async function registryImplementations(
  capability?: string,
): Promise<BusResponse<ImplementationHit[]>> {
  const params = new URLSearchParams()
  if (capability) params.set('capability', capability)
  const res = await apiFetch(`/api/v1/registry/implementations?${params}`)
  return parseJson(res)
}

export async function registryInspect(key: string): Promise<BusResponse<unknown>> {
  const res = await apiFetch(`/api/v1/registry/inspect/${encodeURIComponent(key)}`)
  return parseJson(res)
}

export interface AdmissionFinding {
  code: string
  severity: string
  message: string
}

export interface ImplementationAdmission {
  full_id: string
  capability: string
  declared: string
  justified: string
  ok: boolean
  overclaim: boolean
  underclaim: boolean
  findings: AdmissionFinding[]
}

export interface AdmissionReport {
  ok: boolean
  checked: number
  overclaims: number
  underclaims: number
  items: ImplementationAdmission[]
}

/** Lifecycle vs evidence audit (overclaim = fail). Not full Gate E. */
export async function registryAdmission(): Promise<BusResponse<AdmissionReport>> {
  const res = await apiFetch('/api/v1/registry/admission')
  return parseJson(res)
}

export interface TruthfulAuditItem {
  full_id: string
  ok: boolean
  findings?: string[]
  [key: string]: unknown
}

export interface TruthfulAuditReport {
  ok: boolean
  checked?: number
  items?: TruthfulAuditItem[]
  findings?: string[]
  [key: string]: unknown
}

/** Evidence artifacts required for conformant+ (M1 truthful). */
export async function registryTruthful(): Promise<BusResponse<TruthfulAuditReport>> {
  const res = await apiFetch('/api/v1/registry/truthful')
  return parseJson(res)
}

export interface ProfileSummary {
  id: string
  version?: string
  capability_key?: string
  title?: string
  path: string
}

export async function registryProfiles(): Promise<BusResponse<ProfileSummary[]>> {
  const res = await apiFetch('/api/v1/registry/profiles')
  return parseJson(res)
}

export interface FamilySummary {
  family: string
  capabilities: number
  implementations: number
}

export async function registryFamilies(): Promise<BusResponse<FamilySummary[]>> {
  const res = await apiFetch('/api/v1/registry/families')
  return parseJson(res)
}

export type ResolvePolicyPreset = 'dev' | 'release'

export interface ResolveRejection {
  implementation_id: string
  reason: string
}

/** Explainable registry resolve (POST /api/v1/registry/resolve). */
export interface ResolveDecision {
  capability_key: string
  policy_id: string
  profile_id: string
  chosen?: string | null
  ranked: string[]
  explanation: string[]
  rejected: ResolveRejection[]
}

export async function registryResolve(
  capability: string,
  policyPreset: ResolvePolicyPreset = 'dev',
): Promise<BusResponse<ResolveDecision>> {
  const res = await apiFetch('/api/v1/registry/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ capability, policy_preset: policyPreset }),
  })
  return parseJson(res)
}

export async function registryVerifyEvidence(
  fullId: string,
): Promise<BusResponse<{ ok?: boolean; findings?: string[] }>> {
  const res = await apiFetch(
    `/api/v1/registry/verify-evidence/${encodeURIComponent(fullId)}`,
  )
  return parseJson(res)
}

export interface PilotCatalogEntry {
  id: string
  label: string
  domain: string
  family: string
  fixture: string
  default_input: string
  notes: string
}

/** Multi-domain pilot catalog (Domains 1–4 + text). */
export async function pilotCatalog(): Promise<BusResponse<PilotCatalogEntry[]>> {
  const res = await apiFetch('/api/v1/pilot/catalog')
  return parseJson(res)
}

export interface GraphPatch {
  ops: unknown[]
  rationale?: string
  unresolved?: string[]
  base_revision?: number | null
  patch_id?: string | null
}

export interface PatchApplyResult {
  project: Project
  validation: ValidationReport
  applied_ops: number
  revision?: number
}

/** Propose GraphPatch relative to the current project (server diffs pilot recipe). */
export async function proposePatch(project?: Project): Promise<BusResponse<GraphPatch>> {
  const res = await apiFetch('/api/v1/graph/propose_patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project ? { project } : {}),
  })
  return parseJson(res)
}

export interface IntentProposeResult {
  patch: GraphPatch
  source: 'heuristic' | 'llm' | 'rule_pilot' | string
  dry_run_ok: boolean
  dry_run_errors?: string[]
  model?: string | null
}

/** Intent → GraphPatch (ops only). Heuristic offline; LLM if server has XAI_API_KEY. */
export async function proposeIntent(
  project: Project,
  intent: string,
): Promise<BusResponse<IntentProposeResult>> {
  const res = await apiFetch('/api/v1/graph/propose_intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project, intent }),
  })
  return parseJson(res)
}

export async function applyPatch(
  project: Project,
  patch: GraphPatch,
): Promise<BusResponse<PatchApplyResult>> {
  // PATCH-001: stamp base_revision so server can reject stale applies.
  const stamped: GraphPatch = {
    ...patch,
    base_revision: patch.base_revision ?? project.revision ?? 0,
  }
  const res = await apiFetch('/api/v1/graph/apply_patch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project, patch: stamped }),
  })
  return parseJson(res)
}

// --- Forge (static only; path is resolved on the loom-server host) ---

export interface DepEntry {
  name: string
  source: string
}

export interface PackageInventory {
  path: string
  name: string
  version: string
  edition?: string | null
  description?: string | null
  license?: string | null
  publish?: boolean | null
  is_workspace_root: boolean
  members: string[]
  dependencies: DepEntry[]
  dev_dependencies: DepEntry[]
  features: string[]
  lib_present: boolean
  bins: string[]
  risk_indicators: string[]
  status: string
  notes: string[]
}

export interface InventoryReport {
  root: string
  packages: PackageInventory[]
  scanned_at_unix: number
}

export interface CandidateShape {
  inputs: string[]
  outputs: string[]
  notes: string[]
}

export interface ApiCandidate {
  kind: string
  name: string
  path: string
  line: number
  signature: string
  shape: CandidateShape
  /** FORGE-004: `ast` | `line` */
  extractor?: string
  module_path?: string | null
}

export interface ExtractReport {
  root: string
  package_name: string
  candidates: ApiCandidate[]
  status: string
  /** FORGE-004 */
  files_ast?: number
  files_line_fallback?: number
}

export async function forgeInventory(path: string): Promise<BusResponse<InventoryReport>> {
  const res = await apiFetch('/api/v1/forge/inventory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  })
  return parseJson(res)
}

export async function forgeExtract(path: string): Promise<BusResponse<ExtractReport>> {
  const res = await apiFetch('/api/v1/forge/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  })
  return parseJson(res)
}

export interface AdapterDraft {
  candidate_name: string
  candidate_kind: string
  source_path: string
  source_line: number
  signature: string
  status: string
  capability_id: string
  implementation_id: string
  capability_json: string
  implementation_json: string
  adapter_stub_rs: string
  notes: string[]
  /** FORGE-007: exact_shape | compatible_shape | family_hint | new_proposal */
  mapping_kind?: string
  mapping_score?: number
  mapping_rationale?: string[]
}

export interface DraftReport {
  root: string
  package_name: string
  package_version: string
  drafts: AdapterDraft[]
  status: string
  notes: string[]
}

export interface CapabilityMatchInfo {
  kind: string
  capability_key: string
  capability_id: string
  capability_version: string
  score: number
  rationale: string[]
}

export interface CandidateMatchRow {
  candidate_name: string
  source_path: string
  source_line: number
  signature: string
  mapping: CapabilityMatchInfo
}

export interface MatchReport {
  package_name: string
  ontology_size: number
  matches: CandidateMatchRow[]
  notes: string[]
}

/** FORGE-007: match public fn candidates to registry capability ontology. */
export async function forgeMatch(path: string): Promise<BusResponse<MatchReport>> {
  const res = await apiFetch('/api/v1/forge/match', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  })
  return parseJson(res)
}

/**
 * Ingest Weavatrix facts (`wvx.facts.v0.1`) → extract-shaped candidates.
 * Prefer this over bootstrap AST extract (ADR-0012).
 */
export async function forgeFacts(opts: {
  facts_json?: string
  facts_path?: string
}): Promise<BusResponse<ExtractReport>> {
  const res = await apiFetch('/api/v1/forge/facts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  return parseJson(res)
}

/** FORGE-007 from Weavatrix facts JSON (no bootstrap AST). */
export async function forgeMatchFacts(opts: {
  facts_json?: string
  facts_path?: string
}): Promise<BusResponse<MatchReport>> {
  const res = await apiFetch('/api/v1/forge/match', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  return parseJson(res)
}

/** Static adapter drafts (inventory_only). Optional name filter / server-side out_dir.
 * Server uses registry ontology for FORGE-007 capability matching. */
export async function forgeDraft(
  path: string,
  opts?: { name?: string; out_dir?: string },
): Promise<BusResponse<DraftReport>> {
  const res = await apiFetch('/api/v1/forge/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      path,
      name: opts?.name,
      out_dir: opts?.out_dir,
    }),
  })
  return parseJson(res)
}

/** Draft from Weavatrix facts (preferred path). */
export async function forgeDraftFacts(opts: {
  facts_json?: string
  facts_path?: string
  name?: string
  out_dir?: string
}): Promise<BusResponse<DraftReport>> {
  const res = await apiFetch('/api/v1/forge/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  })
  return parseJson(res)
}

export interface InstallCandidateResult {
  implementation_id: string
  capability_key: string
  capability_written?: string | null
  path: string
}

export interface RegisterCandidatesReport {
  package_name: string
  considered: number
  installed: InstallCandidateResult[]
  skipped: string[]
  notes: string[]
}

/**
 * Draft + install matching implementations into the local registry as **candidates**.
 * Default only_matched: only ontology-reusing mappings (not raw crates as Library rows).
 */
export async function forgeRegisterCandidates(
  path: string,
  opts?: { name?: string; only_matched?: boolean },
): Promise<BusResponse<RegisterCandidatesReport>> {
  const res = await apiFetch('/api/v1/forge/register-candidates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      path,
      name: opts?.name,
      only_matched: opts?.only_matched ?? true,
    }),
  })
  return parseJson(res)
}

export interface CargoSearchHit {
  name: string
  version: string
  description: string
  local_path?: string | null
}

export interface CargoSearchReport {
  query: string
  hits: CargoSearchHit[]
  notes: string[]
}

/** Interactive crates.io search via host `cargo search` (server-side). */
export async function forgeCargoSearch(
  q: string,
  limit = 8,
): Promise<BusResponse<CargoSearchReport>> {
  const params = new URLSearchParams({ q, limit: String(limit) })
  const res = await apiFetch(`/api/v1/forge/cargo-search?${params}`)
  return parseJson(res)
}

export async function forgeWorkspaceRoots(): Promise<
  BusResponse<{ roots: string[] }>
> {
  const res = await apiFetch('/api/v1/forge/workspace-roots')
  return parseJson(res)
}

export interface CompileAdapterReport {
  implementation_id: string
  crate_name: string
  out_dir: string
  capability_key: string
  mapping_kind: string
  status: string
  compile_ok?: boolean | null
  compile_log?: string | null
  files_written: number
  sdk_emit_template?: string | null
  notes: string[]
}

export interface CompileBatchReport {
  package_root: string
  out_root: string
  adapters: CompileAdapterReport[]
  compile_rate: number
  notes: string[]
}

/** FORGE-008: write compileable adapter crates; optional cargo check on server host. */
export async function forgeCompile(
  path: string,
  outDir: string,
  opts?: { name?: string; check?: boolean },
): Promise<BusResponse<CompileBatchReport>> {
  const res = await apiFetch('/api/v1/forge/compile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      path,
      out_dir: outDir,
      name: opts?.name,
      check: opts?.check ?? true,
    }),
  })
  return parseJson(res)
}

export interface GateCCaseResult {
  package_rel: string
  fn_name: string
  expected_capability: string
  found: boolean
  extractor?: string | null
  mapping_kind?: string | null
  mapped_capability?: string | null
  mapping_correct: boolean
  compile?: CompileAdapterReport | null
  notes: string[]
}

export interface GateCReport {
  cases: GateCCaseResult[]
  extraction_recall: number
  mapping_accuracy: number
  compile_rate: number
  false_semantic_mappings: number
  pilot_go: boolean
  notes: string[]
}

/** Gate C pilot economics harness (fixture metrics; not production admit). */
export async function forgeGateC(opts?: {
  workspace?: string
  check?: boolean
}): Promise<BusResponse<GateCReport>> {
  const res = await apiFetch('/api/v1/forge/gate-c', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      workspace: opts?.workspace,
      check: opts?.check ?? true,
    }),
  })
  return parseJson(res)
}
