import type { Project } from '../types'
import { ensurePositions } from './project'

const STORAGE_KEY = 'loom-studio.project.v1'
const META_KEY = 'loom-studio.meta.v1'

export interface SaveMeta {
  savedAt: string
  name: string
  id: string
}

function projectIsRunnableShape(project: Project): boolean {
  if (!project?.schema_version || !Array.isArray(project.instances)) return false
  if (project.instances.length === 0) return false
  // Prefer projects that still embed capability contracts. Server can hydrate
  // missing caps from the registry, but a completely empty caps list with
  // instances usually means a corrupt/partial save — fall back to pilot.
  const caps = Array.isArray(project.capabilities) ? project.capabilities : []
  if (caps.length === 0) return false
  return true
}

export function loadProject(): Project | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const project = JSON.parse(raw) as Project
    if (!projectIsRunnableShape(project)) return null
    return ensurePositions(project)
  } catch {
    return null
  }
}

export function saveProject(project: Project): SaveMeta {
  const meta: SaveMeta = {
    savedAt: new Date().toISOString(),
    name: project.name,
    id: project.id,
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(project))
  localStorage.setItem(META_KEY, JSON.stringify(meta))
  return meta
}

export function clearSavedProject(): void {
  localStorage.removeItem(STORAGE_KEY)
  localStorage.removeItem(META_KEY)
}

export function loadMeta(): SaveMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY)
    if (!raw) return null
    return JSON.parse(raw) as SaveMeta
  } catch {
    return null
  }
}

export function downloadProjectFile(project: Project): void {
  const blob = new Blob([JSON.stringify(project, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${project.id || 'project'}.wvx.json`
  a.click()
  URL.revokeObjectURL(url)
}

export async function readProjectFile(file: File): Promise<Project> {
  const text = await file.text()
  const project = JSON.parse(text) as Project
  if (!project?.schema_version || !Array.isArray(project.instances)) {
    throw new Error('Not a valid WVX project JSON')
  }
  return ensurePositions(project)
}
