import { describe, expect, test } from 'bun:test'
import type { Project, SavedRequest } from './types'
import { addFolder, childFolders, findFolder, folderPath, listFolders, removeFolder, requestsIn } from './folders'

const saved = (id: string, folderId?: string): SavedRequest => ({
  id,
  name: id,
  request: { method: 'GET', url: 'https://x.test', headers: [], body: '', bodyType: 'none' },
  ...(folderId ? { folderId } : {})
})
const empty = (): Project => ({ id: 'p', name: 'P', requests: [] })

function tree() {
  const a = addFolder(empty(), ' Auth ')
  const b = addFolder(a.project, 'Login', a.folder.id)
  const c = addFolder(b.project, 'Users')
  return { project: c.project, auth: a.folder, login: b.folder, users: c.folder }
}

describe('folders', () => {
  test('adds root and nested folders without mutating the input', () => {
    const base = empty()
    const { project, auth, login, users } = tree()
    expect(auth.name).toBe('Auth')
    expect(childFolders(project).map((f) => f.id)).toEqual([auth.id, users.id])
    expect(childFolders(project, auth.id).map((f) => f.id)).toEqual([login.id])
    addFolder(base, 'X')
    expect(base.folders).toBeUndefined()
  })

  test('rejects an empty name and an unknown parent', () => {
    expect(() => addFolder(empty(), '  ')).toThrow(/empty/)
    expect(() => addFolder(empty(), 'X', 'nope')).toThrow(/not found/)
  })

  test('paths and depth-first listing', () => {
    const { project, login } = tree()
    expect(folderPath(project, login.id)).toBe('Auth/Login')
    expect(listFolders(project).map((f) => [f.path, f.depth])).toEqual([['Auth', 0], ['Auth/Login', 1], ['Users', 0]])
  })

  test('finds by id or case-insensitive path; ambiguous path errors', () => {
    const { project, login } = tree()
    expect(findFolder(project, login.id).id).toBe(login.id)
    expect(findFolder(project, 'auth/login').id).toBe(login.id)
    expect(() => findFolder(project, 'Login')).toThrow(/not found/)
    expect(() => findFolder(addFolder(project, 'users').project, 'Users')).toThrow(/ambiguous/)
  })

  test('removeFolder drops the subtree with its requests and nothing else', () => {
    const { project, auth, login, users } = tree()
    const full = { ...project, requests: [saved('root'), saved('a', auth.id), saved('l', login.id), saved('u', users.id)] }
    const next = removeFolder(full, auth.id)
    expect(next.folders?.map((f) => f.id)).toEqual([users.id])
    expect(next.requests.map((r) => r.id)).toEqual(['root', 'u'])
  })

  test('requests at the root include ones whose folder no longer exists', () => {
    const { project, auth } = tree()
    const full = { ...project, requests: [saved('root'), saved('a', auth.id), saved('orphan', 'gone')] }
    expect(requestsIn(full).map((r) => r.id)).toEqual(['root', 'orphan'])
    expect(requestsIn(full, auth.id).map((r) => r.id)).toEqual(['a'])
  })

  test('projects stored before folders existed still work', () => {
    const old = { ...empty(), requests: [saved('r')] }
    expect(listFolders(old)).toEqual([])
    expect(requestsIn(old).map((r) => r.id)).toEqual(['r'])
  })
})
