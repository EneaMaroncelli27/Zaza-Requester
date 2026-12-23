import type { Folder, Project, SavedRequest } from './types'

// Pure helpers over a project's folder tree, shared by the UI store and the MCP
// store operations. Folders are a flat list linked by parentId; none of these
// functions mutate their input.

/** Direct subfolders of a folder, or of the project root when parentId is omitted. */
export function childFolders(project: Project, parentId?: string): Folder[] {
  return (project.folders ?? []).filter((f) => f.parentId === parentId)
}

/** Requests directly inside a folder. The root also shows requests whose folder is gone. */
export function requestsIn(project: Project, folderId?: string): SavedRequest[] {
  if (folderId) return project.requests.filter((r) => r.folderId === folderId)
  const known = new Set((project.folders ?? []).map((f) => f.id))
  return project.requests.filter((r) => !r.folderId || !known.has(r.folderId))
}

export interface ListedFolder {
  folder: Folder
  path: string
  depth: number
}

/** Every folder, depth-first, with its slash-separated path (e.g. "Auth/Login"). */
export function listFolders(project: Project): ListedFolder[] {
  const walk = (parentId: string | undefined, prefix: string, depth: number): ListedFolder[] =>
    childFolders(project, parentId).flatMap((folder) => {
      const path = prefix + folder.name
      return [{ folder, path, depth }, ...walk(folder.id, `${path}/`, depth + 1)]
    })
  return walk(undefined, '', 0)
}

export function folderPath(project: Project, folderId: string): string | undefined {
  return listFolders(project).find((f) => f.folder.id === folderId)?.path
}

/** Resolve a folder by id or by case-insensitive path from the project root. */
export function findFolder(project: Project, ref: string): Folder {
  const byId = project.folders?.find((f) => f.id === ref)
  if (byId) return byId
  const byPath = listFolders(project).filter((f) => f.path.toLowerCase() === ref.toLowerCase())
  if (byPath.length === 1) return byPath[0].folder
  if (byPath.length > 1) throw new Error(`Folder path "${ref}" is ambiguous; use its id`)
  throw new Error(`Folder not found in project "${project.name}": ${ref}`)
}

export function addFolder(project: Project, name: string, parentId?: string): { project: Project; folder: Folder } {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Folder name is empty')
  const folders = project.folders ?? []
  if (parentId && !folders.some((f) => f.id === parentId)) throw new Error(`Parent folder not found: ${parentId}`)
  const folder: Folder = { id: crypto.randomUUID(), name: trimmed, ...(parentId ? { parentId } : {}) }
  return { project: { ...project, folders: [...folders, folder] }, folder }
}

/** Remove a folder together with all its subfolders and the requests inside them. */
export function removeFolder(project: Project, folderId: string): Project {
  const doomed = new Set<string>()
  const collect = (id: string): void => {
    doomed.add(id)
    childFolders(project, id).forEach((f) => collect(f.id))
  }
  collect(folderId)
  return {
    ...project,
    folders: (project.folders ?? []).filter((f) => !doomed.has(f.id)),
    requests: project.requests.filter((r) => !r.folderId || !doomed.has(r.folderId))
  }
}
