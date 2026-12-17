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

  test('setVariable inserts, then updates in place by key', () => {
    const a = ops.setVariable(empty(), 'token', 'abc')
    expect(a.store.variables).toEqual([{ key: 'token', value: 'abc', enabled: true }])
    const b = ops.setVariable(a.store, 'token', 'xyz')
    expect(b.store.variables).toEqual([{ key: 'token', value: 'xyz', enabled: true }])
    const c = ops.setVariable(b.store, 'token', 'xyz', false)
    expect(c.store.variables).toEqual([{ key: 'token', value: 'xyz', enabled: false }])
  })

  test('setVariable keeps enabled flag when omitted on update, does not mutate input', () => {
    const a = ops.setVariable(empty(), 'k', '1', false).store
    const b = ops.setVariable(a, 'k', '2')
    expect(b.store.variables?.[0]).toEqual({ key: 'k', value: '2', enabled: false })
    expect(a.variables?.[0].value).toBe('1')
  })

  test('setVariable rejects names that can never resolve', () => {
    for (const bad of ['', ' ', 'has space', 'a/b', '{{x}}']) {
      expect(() => ops.setVariable(empty(), bad, 'v')).toThrow(/name/i)
    }
    expect(() => ops.setVariable(empty(), 'ok.name-1_x', 'v')).not.toThrow()
  })

  test('deleteVariable removes by key and errors when missing', () => {
    const s = ops.setVariable(empty(), 'a', '1').store
    expect(ops.deleteVariable(s, 'a').variables).toEqual([])
    expect(() => ops.deleteVariable(s, 'zzz')).toThrow(/not found/)
  })
})
