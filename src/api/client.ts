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

async function parseJson<T>(response: Response): Promise<T> {
  const text = await response.text()
  if (!response.ok) {
    try {
      const body = JSON.parse(text) as { diagnostics?: string[]; message?: string }
      const msg = body.diagnostics?.join('; ') || body.message || text
      throw new ApiError(msg || response.statusText, response.status)
    } catch (e) {
      if (e instanceof ApiError) throw e
      throw new ApiError(text || response.statusText, response.status)
    }
  }
  return JSON.parse(text) as T
}

export async function health(signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch('/health', { signal, cache: 'no-store' })
    if (!res.ok) return false
    const body = await res.json().catch(() => null) as { ok?: boolean } | null
    return body?.ok === true
  } catch {
    return false
  }
}

export async function validateProject(project: Project): Promise<BusResponse<ValidationReport>> {
  const res = await fetch('/api/v1/project/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ project }),
  })
  return parseJson(res)
}

export async function runProject(
  project: Project,
  inputJson: string,
  impls: Record<string, string> = {},
): Promise<BusResponse<RunResult>> {
  const res = await fetch('/api/v1/project/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ project, input_json: inputJson, impls }),
  })
  return parseJson(res)
}

export async function exportRust(
  project: Project,
  impls: Record<string, string> = {},
): Promise<BusResponse<GeneratedWorkspace>> {
  const res = await fetch('/api/v1/project/export-rust', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ project, impls }),
  })
  return parseJson(res)
}

export async function registrySummary(): Promise<BusResponse<RegistrySummary>> {
  const res = await fetch('/api/v1/registry/summary', { headers: { Accept: 'application/json' } })
  return parseJson(res)
}

export async function registrySearch(q: string): Promise<BusResponse<CapabilityHit[]>> {
  const res = await fetch(`/api/v1/registry/search?q=${encodeURIComponent(q)}`, {
    headers: { Accept: 'application/json' },
  })
  return parseJson(res)
}

export async function registryImplementations(
  capability?: string,
): Promise<BusResponse<ImplementationHit[]>> {
  const params = new URLSearchParams()
  if (capability) params.set('capability', capability)
  const res = await fetch(`/api/v1/registry/implementations?${params}`, {
    headers: { Accept: 'application/json' },
  })
  return parseJson(res)
}

export async function registryInspect(key: string): Promise<BusResponse<unknown>> {
  const res = await fetch(`/api/v1/registry/inspect/${encodeURIComponent(key)}`, {
    headers: { Accept: 'application/json' },
  })
  return parseJson(res)
}

export interface GraphPatch {
  ops: unknown[]
  rationale?: string
  unresolved?: string[]
}

export interface PatchApplyResult {
  project: Project
  validation: ValidationReport
  applied_ops: number
}

export async function proposePatch(): Promise<BusResponse<GraphPatch>> {
  const res = await fetch('/api/v1/graph/propose_patch', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: '{}',
  })
  return parseJson(res)
}

export async function applyPatch(
  project: Project,
  patch: GraphPatch,
): Promise<BusResponse<PatchApplyResult>> {
  const res = await fetch('/api/v1/graph/apply_patch', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ project, patch }),
  })
  return parseJson(res)
}
