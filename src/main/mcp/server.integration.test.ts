import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { AppStore, RequestData } from '../../shared/types'
import { startMcpHttp, type McpHttpHandle } from './server'

let store: AppStore = { history: [], projects: [] }
let changed = 0
let lastExecuted: RequestData | null = null
let handle: McpHttpHandle
const TOKEN = 'secret-token'

beforeAll(async () => {
  handle = await startMcpHttp(
    {
      readStore: () => store,
      writeStore: (s) => { store = s },
      onStoreChanged: () => { changed++ },
      execute: async (r) => { lastExecuted = r; return { status: 200, statusText: 'OK', headers: [], body: 'hi', durationMs: 1, sizeBytes: 2 } }
    },
    { port: 0, token: TOKEN }
  )
})
afterAll(() => handle.close())

const url = () => new URL(`http://127.0.0.1:${handle.port}/mcp`)

async function connect(token = TOKEN): Promise<Client> {
  const c = new Client({ name: 't', version: '0' })
  await c.connect(new StreamableHTTPClientTransport(url(), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }))
  return c
}

test('rejects missing/wrong token', async () => {
  expect((await fetch(url(), { method: 'POST' })).status).toBe(401)
  expect((await fetch(url(), { method: 'POST', headers: { Authorization: 'Bearer nope' } })).status).toBe(401)
})

test('lists tools', async () => {
  const c = await connect()
  const names = (await c.listTools()).tools.map((t) => t.name)
  for (const n of ['list_projects', 'save_request', 'send_request', 'import_curl', 'delete_request', 'list_variables', 'set_variable', 'delete_variable']) expect(names).toContain(n)
  await c.close()
})

test('save_request persists into project and notifies UI', async () => {
  const c = await connect()
  const before = changed
  const r = await c.callTool({ name: 'save_request', arguments: { project: 'Demo', name: 'ping', url: 'https://x.test/p', method: 'POST', body: '{"a":1}' } })
  expect(r.isError).toBeFalsy()
  expect(store.projects[0].name).toBe('Demo')
  expect(store.projects[0].requests[0].request).toMatchObject({ method: 'POST', bodyType: 'json', url: 'https://x.test/p' })
  expect(changed).toBe(before + 1)
  await c.close()
})

test('send_request by id and import_curl', async () => {
  const c = await connect()
  const id = store.projects[0].requests[0].id
  const sent = await c.callTool({ name: 'send_request', arguments: { request_id: id } })
  expect((sent.content as { text: string }[])[0].text).toContain('"status": 200')
  const imp = await c.callTool({ name: 'import_curl', arguments: { curl: "curl -X PUT 'https://y.test/z' -H 'A: b'", project: 'Demo', name: 'from curl' } })
  expect(imp.isError).toBeFalsy()
  expect(store.projects[0].requests).toHaveLength(2)
  expect(store.projects[0].requests[1].request.method).toBe('PUT')
  const bad = await c.callTool({ name: 'get_request', arguments: { request_id: 'nope' } })
  expect(bad.isError).toBe(true)
  await c.close()
})

test('set_variable / list_variables / delete_variable round trip and notify UI', async () => {
  const c = await connect()
  const before = changed
  const set = await c.callTool({ name: 'set_variable', arguments: { key: 'token', value: 'abc' } })
  expect(set.isError).toBeFalsy()
  expect(store.variables).toEqual([{ key: 'token', value: 'abc', enabled: true }])
  expect(changed).toBe(before + 1)
  const list = await c.callTool({ name: 'list_variables', arguments: {} })
  expect((list.content as { text: string }[])[0].text).toContain('"token"')
  const bad = await c.callTool({ name: 'set_variable', arguments: { key: 'bad name', value: 'x' } })
  expect(bad.isError).toBe(true)
  const del = await c.callTool({ name: 'delete_variable', arguments: { key: 'token' } })
  expect(del.isError).toBeFalsy()
  expect(store.variables).toEqual([])
  expect(changed).toBe(before + 2)
  await c.close()
})

test('send_request resolves variables for saved and inline requests, keeps stored request literal', async () => {
  const c = await connect()
  await c.callTool({ name: 'set_variable', arguments: { key: 'host', value: 'v.test' } })
  const saved = await c.callTool({ name: 'save_request', arguments: { project: 'Vars', name: 'v', url: 'https://{{host}}/p', headers: [{ key: 'X', value: '{{host}}' }] } })
  expect(saved.isError).toBeFalsy()
  const id = store.projects.find((p) => p.name === 'Vars')!.requests[0].id
  await c.callTool({ name: 'send_request', arguments: { request_id: id } })
  expect(lastExecuted?.url).toBe('https://v.test/p')
  expect(lastExecuted?.headers[0].value).toBe('v.test')
  expect(store.projects.find((p) => p.name === 'Vars')!.requests[0].request.url).toBe('https://{{host}}/p')
  await c.callTool({ name: 'send_request', arguments: { url: 'https://{{host}}/inline' } })
  expect(lastExecuted?.url).toBe('https://v.test/inline')
  const miss = await c.callTool({ name: 'send_request', arguments: { url: 'https://x.test/{{nope}}' } })
  expect((miss.content as { text: string }[])[0].text).toContain('"undefinedVariables"')
  await c.close()
})

test('folders: create nested, save into, list and delete over MCP', async () => {
  const c = await connect()
  const textOf = (r: unknown) => (r as { content: { text: string }[] }).content[0].text
  const call = (name: string, args: Record<string, unknown>) => c.callTool({ name, arguments: args })
  const proj = () => store.projects.find((p) => p.name === 'Tree')!

  await call('create_project', { name: 'Tree' })
  const before = changed
  await call('create_folder', { project: 'Tree', name: 'Auth' })
  const nested = JSON.parse(textOf(await call('create_folder', { project: 'Tree', name: 'Login', parent: 'auth' })))
  expect(nested.path).toBe('Auth/Login')
  expect(changed).toBe(before + 2)

  await call('save_request', { project: 'Tree', folder: 'Auth/Login', name: 'in', url: 'https://x.test/in' })
  await call('import_curl', { project: 'Tree', folder: nested.folderId, name: 'curl', curl: 'curl https://x.test/c' })
  await call('save_request', { project: 'Tree', name: 'root', url: 'https://x.test/root' })
  expect(proj().requests.map((r) => r.folderId)).toEqual([nested.folderId, nested.folderId, undefined])

  const listed = JSON.parse(textOf(await call('list_projects', {}))).find((p: { name: string }) => p.name === 'Tree')
  expect(listed.folders.map((f: { path: string }) => f.path)).toEqual(['Auth', 'Auth/Login'])
  expect(listed.requests[0].folder).toBe('Auth/Login')
  expect(JSON.parse(textOf(await call('get_request', { request_id: proj().requests[0].id }))).folder).toBe('Auth/Login')

  // A bad folder fails without writing anything, not even a missing project.
  const bad = await call('save_request', { project: 'Fresh', folder: 'nope', name: 'x', url: 'https://x.test' })
  expect(bad.isError).toBe(true)
  expect(store.projects.some((p) => p.name === 'Fresh')).toBe(false)

  expect((await call('delete_folder', { project: 'Tree', folder: 'Auth' })).isError).toBeFalsy()
  expect(proj().folders).toEqual([])
  expect(proj().requests.map((r) => r.name)).toEqual(['root'])
  await c.close()
})
