import { findCapability } from './project'
import { typeKey } from './typesCompat'
import type { Diagnostic, PortPath, Project } from '../types'
import { portTypeLabel } from '../types'

function portType(project: Project, path: PortPath, asOutput: boolean): string | null {
  const inst = project.instances.find(i => i.id === path.instance)
  if (!inst) return null
  const cap = findCapability(project, inst.capability)
  if (!cap) return null
  const list = asOutput ? cap.outputs : cap.inputs
  const port = list.find(p => p.id === path.port)
  if (!port) return null
  return typeKey(port.type)
}

/** Local structural checks for edge coloring (server remains authoritative). */
export function localBindingDiagnostics(project: Project): Diagnostic[] {
  const out: Diagnostic[] = []
  for (const b of project.bindings) {
    const fromT = portType(project, b.from, true)
    const toT = portType(project, b.to, false)
    const path = `${b.from.instance}.${b.from.port}→${b.to.instance}.${b.to.port}`
    if (fromT === null) {
      out.push({
        code: 'binding.missing_from_port',
        severity: 'error',
        message: `Unknown output port ${b.from.instance}.${b.from.port}`,
        path,
      })
      continue
    }
    if (toT === null) {
      out.push({
        code: 'binding.missing_to_port',
        severity: 'error',
        message: `Unknown input port ${b.to.instance}.${b.to.port}`,
        path,
      })
      continue
    }
    if (fromT !== toT) {
      out.push({
        code: 'binding.type_mismatch',
        severity: 'error',
        message: `Type mismatch: ${b.from.instance}.${b.from.port} is \`${fromT}\`, ${b.to.instance}.${b.to.port} expects \`${toT}\``,
        path,
      })
    }
  }
  return out
}

export function edgeErrorPaths(diagnostics: Diagnostic[]): Set<string> {
  const set = new Set<string>()
  for (const d of diagnostics) {
    if (d.severity !== 'error') continue
    if (!d.path) continue
    // path form: a.b→c.d or a.b->c.d
    const norm = d.path.replace('→', '->')
    if (norm.includes('->')) set.add(norm)
  }
  return set
}

export function formatPortType(project: Project, path: PortPath, asOutput: boolean): string {
  const inst = project.instances.find(i => i.id === path.instance)
  if (!inst) return '?'
  const cap = findCapability(project, inst.capability)
  if (!cap) return '?'
  const list = asOutput ? cap.outputs : cap.inputs
  const port = list.find(p => p.id === path.port)
  return port ? portTypeLabel(port.type) : '?'
}
