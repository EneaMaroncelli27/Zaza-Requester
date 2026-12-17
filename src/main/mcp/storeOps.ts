import type { AppStore, Project, RequestData, SavedRequest, Variable } from '../../shared/types'

// Pure helpers over AppStore. Each returns a NEW store (never mutates) so the
// caller decides when to persist. Errors are thrown as plain Error with a
// message meant for the agent to read.

export function findProject(store: AppStore, ref: string): Project {
  const byId = store.projects.find((p) => p.id === ref)
  if (byId) return byId
  const byName = store.projects.filter((p) => p.name.toLowerCase() === ref.toLowerCase())
  if (byName.length === 1) return byName[0]
  if (byName.length > 1) throw new Error(`Project name "${ref}" is ambiguous; use its id`)
  throw new Error(`Project not found: ${ref}`)
}

export function createProject(store: AppStore, name: string): { store: AppStore; project: Project } {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Project name is empty')
  const project: Project = { id: crypto.randomUUID(), name: trimmed, requests: [] }
  return { store: { ...store, projects: [...store.projects, project] }, project }
}

export function deleteProject(store: AppStore, ref: string): AppStore {
  const p = findProject(store, ref)
  return { ...store, projects: store.projects.filter((x) => x.id !== p.id) }
}

function mapProject(store: AppStore, id: string, fn: (p: Project) => Project): AppStore {
  return { ...store, projects: store.projects.map((p) => (p.id === id ? fn(p) : p)) }
}

export function saveRequest(
  store: AppStore,
  projectRef: string,
  name: string,
  request: RequestData,
  opts: { createProjectIfMissing?: boolean } = {}
): { store: AppStore; project: Project; saved: SavedRequest } {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Request name is empty')
  let s = store
  let project: Project
  try {
    project = findProject(s, projectRef)
  } catch (e) {
    if (!opts.createProjectIfMissing) throw e
    const created = createProject(s, projectRef)
    s = created.store
    project = created.project
  }
  const saved: SavedRequest = { id: crypto.randomUUID(), name: trimmed, request }
  s = mapProject(s, project.id, (p) => ({ ...p, requests: [...p.requests, saved] }))
  return { store: s, project: findProject(s, project.id), saved }
}

export function findRequest(store: AppStore, requestId: string): { project: Project; saved: SavedRequest } {
  for (const project of store.projects) {
    const saved = project.requests.find((r) => r.id === requestId)
    if (saved) return { project, saved }
  }
  throw new Error(`Request not found: ${requestId}`)
}

export function updateRequest(
  store: AppStore,
  requestId: string,
  patch: { name?: string; request?: Partial<RequestData> }
): { store: AppStore; saved: SavedRequest } {
  const { project, saved } = findRequest(store, requestId)
  const next: SavedRequest = {
    ...saved,
    name: patch.name?.trim() || saved.name,
    request: { ...saved.request, ...(patch.request ?? {}) }
  }
  return {
    store: mapProject(store, project.id, (p) => ({
      ...p,
      requests: p.requests.map((r) => (r.id === requestId ? next : r))
    })),
    saved: next
  }
}

export function deleteRequest(store: AppStore, requestId: string): AppStore {
  const { project } = findRequest(store, requestId)
  return mapProject(store, project.id, (p) => ({
    ...p,
    requests: p.requests.filter((r) => r.id !== requestId)
  }))
}

// Names must match what applyVariables can resolve ({{name}} → [\w.-]+).
const VARIABLE_NAME = /^[\w.-]+$/

/** Insert or update a global variable by key. `enabled` is kept on update when omitted. */
export function setVariable(
  store: AppStore,
  key: string,
  value: string,
  enabled?: boolean
): { store: AppStore; variable: Variable } {
  if (!VARIABLE_NAME.test(key)) {
    throw new Error(`Invalid variable name "${key}": use letters, digits, "_", "." or "-" only`)
  }
  const vars = store.variables ?? []
  const existing = vars.find((v) => v.key === key)
  const variable: Variable = { key, value, enabled: enabled ?? existing?.enabled ?? true }
  const next = existing ? vars.map((v) => (v === existing ? variable : v)) : [...vars, variable]
  return { store: { ...store, variables: next }, variable }
}

export function deleteVariable(store: AppStore, key: string): AppStore {
  const vars = store.variables ?? []
  if (!vars.some((v) => v.key === key)) throw new Error(`Variable not found: ${key}`)
  return { ...store, variables: vars.filter((v) => v.key !== key) }
}
