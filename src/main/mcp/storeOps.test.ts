import { describe, expect, test } from 'bun:test'
import type { AppStore, RequestData } from '../../shared/types'
import * as ops from './storeOps'

const req: RequestData = { method: 'GET', url: 'https://x.test', headers: [], body: '', bodyType: 'none' }
const empty = (): AppStore => ({ history: [], projects: [] })

describe('storeOps', () => {
  test('createProject adds and rejects empty', () => {
    const { store, project } = ops.createProject(empty(), '  Api  ')
    expect(store.projects).toHaveLength(1)
    expect(project.name).toBe('Api')
    expect(() => ops.createProject(empty(), ' ')).toThrow()
  })

  test('saveRequest finds project by id or case-insensitive name', () => {
    const { store, project } = ops.createProject(empty(), 'Api')
    const a = ops.saveRequest(store, project.id, 'one', req)
    const b = ops.saveRequest(a.store, 'api', 'two', req)
    expect(b.store.projects[0].requests.map((r) => r.name)).toEqual(['one', 'two'])
  })

  test('saveRequest errors on missing project unless createProjectIfMissing', () => {
    expect(() => ops.saveRequest(empty(), 'nope', 'n', req)).toThrow(/not found/)
    const r = ops.saveRequest(empty(), 'New', 'n', req, { createProjectIfMissing: true })
    expect(r.store.projects[0].name).toBe('New')
    expect(r.store.projects[0].requests).toHaveLength(1)
  })

  test('does not mutate input store', () => {
    const base = ops.createProject(empty(), 'P').store
    ops.saveRequest(base, 'P', 'n', req)
    expect(base.projects[0].requests).toHaveLength(0)
  })

  test('updateRequest merges partial request', () => {
    const s = ops.saveRequest(empty(), 'P', 'n', req, { createProjectIfMissing: true })
    const u = ops.updateRequest(s.store, s.saved.id, { request: { method: 'POST', body: '{}' } })
    expect(u.saved.request.method).toBe('POST')
    expect(u.saved.request.url).toBe('https://x.test')
    expect(u.saved.name).toBe('n')
  })

  test('deleteRequest / deleteProject', () => {
    const s = ops.saveRequest(empty(), 'P', 'n', req, { createProjectIfMissing: true })
    expect(ops.deleteRequest(s.store, s.saved.id).projects[0].requests).toHaveLength(0)
    expect(ops.deleteProject(s.store, 'P').projects).toHaveLength(0)
    expect(() => ops.deleteRequest(s.store, 'zzz')).toThrow()
  })
})
