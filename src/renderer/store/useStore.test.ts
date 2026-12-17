import { test, expect, beforeEach } from 'bun:test'
import type { AppStore, Variable } from '@shared/types'

const writes: AppStore[] = []
let disk: AppStore = { history: [], projects: [], variables: [] }
;(globalThis as any).window = {
  addEventListener: () => {},
  api: {
    readStore: async () => disk,
    writeStore: async (s: AppStore) => { writes.push(s) }
  }
}
const { useStore } = await import('./useStore')

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const v = (key: string, value: string): Variable => ({ key, value, enabled: true })

beforeEach(async () => {
  writes.length = 0
  disk = { history: [], projects: [], variables: [] }
  useStore.setState({ initialized: false, variables: [] })
  await useStore.getState().initStore()
})

test('setVariables updates state immediately but debounces the disk write', async () => {
  useStore.getState().setVariables([v('a', '1')])
  useStore.getState().setVariables([v('a', '12')])
  useStore.getState().setVariables([v('a', '123')])
  expect(useStore.getState().variables[0].value).toBe('123')
  expect(writes.length).toBe(0)
  await sleep(450)
  expect(writes.length).toBe(1)
  expect(writes[0].variables).toEqual([v('a', '123')])
})

test('reload after init (MCP store change) does not overwrite in-memory variables', async () => {
  useStore.getState().setVariables([v('typed', 'x')])
  disk = { history: [], projects: [], variables: [v('old', 'stale')] }
  await useStore.getState().initStore()
  expect(useStore.getState().variables).toEqual([v('typed', 'x')])
})

test('reload with no pending local edit takes variables from disk (agent set them via MCP)', async () => {
  await sleep(450)
  disk = { history: [], projects: [], variables: [v('agent', '1')] }
  await useStore.getState().initStore()
  expect(useStore.getState().variables).toEqual([v('agent', '1')])
})

test('first load takes variables from disk, defaulting to empty for old stores', async () => {
  disk = { history: [], projects: [], variables: [v('d', '1')] }
  useStore.setState({ initialized: false })
  await useStore.getState().initStore()
  expect(useStore.getState().variables).toEqual([v('d', '1')])
  disk = { history: [], projects: [] }
  useStore.setState({ initialized: false })
  await useStore.getState().initStore()
  expect(useStore.getState().variables).toEqual([])
})
