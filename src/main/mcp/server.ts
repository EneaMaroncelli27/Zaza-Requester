import http from 'node:http'
import crypto from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import type { AppStore, RequestData, ResponseData } from '../../shared/types'
import { parseCurl } from '../../renderer/lib/curlParser'
import { applyVariables } from '../../shared/variables'
import { folderPath, listFolders } from '../../shared/folders'
import * as ops from './storeOps'

export interface McpDeps {
  readStore: () => AppStore
  writeStore: (s: AppStore) => void
  execute: (req: RequestData) => Promise<ResponseData>
  /** Called after the agent changed the store so the UI can reload it. */
  onStoreChanged: () => void
}

const requestShape = {
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']).default('GET'),
  url: z.string().min(1).describe('Full URL including scheme'),
  headers: z
    .array(z.object({ key: z.string(), value: z.string(), enabled: z.boolean().default(true) }))
    .default([]),
  body: z.string().default('').describe('Raw request body'),
  bodyType: z.enum(['none', 'raw', 'json', 'urlencoded']).optional().describe('Defaults to none when body is empty, json otherwise')
}

type RequestInput = {
  method: RequestData['method']
  url: string
  headers: RequestData['headers']
  body: string
  bodyType?: RequestData['bodyType']
}

function toRequestData(i: RequestInput): RequestData {
  return {
    method: i.method,
    url: i.url,
    headers: i.headers,
    body: i.body,
    bodyType: i.bodyType ?? (i.body ? 'json' : 'none')
  }
}

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
})
const fail = (e: unknown) => ({
  isError: true as const,
  content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }]
})

// Bodies can be huge; cap what goes back into the agent's context.
const MAX_BODY_CHARS = 50_000
function summarizeResponse(r: ResponseData, undefinedVariables: string[] = []) {
  const truncated = r.body.length > MAX_BODY_CHARS
  return {
    ...(undefinedVariables.length ? { undefinedVariables } : {}),
    status: r.status,
    statusText: r.statusText,
    durationMs: r.durationMs,
    sizeBytes: r.sizeBytes,
    headers: r.headers,
    body: truncated ? r.body.slice(0, MAX_BODY_CHARS) : r.body,
    bodyTruncated: truncated
  }
}

export function createMcpServer(deps: McpDeps): McpServer {
  const server = new McpServer({ name: 'zaza-requester', version: '0.1.0' })

  // Run a store mutation: read fresh, apply, write, tell the UI.
  const mutate = <T>(fn: (s: AppStore) => { store: AppStore; result: T }): T => {
    const { store, result } = fn(deps.readStore())
    deps.writeStore(store)
    deps.onStoreChanged()
    return result
  }

  server.registerTool(
    'list_projects',
    { description: 'List projects with their folders (id, path) and saved requests (id, name, method, url, folder path).' },
    async () => {
      try {
        return text(
          deps.readStore().projects.map((p) => ({
            id: p.id,
            name: p.name,
            folders: listFolders(p).map(({ folder, path }) => ({ id: folder.id, path })),
            requests: p.requests.map((r) => ({
              id: r.id,
              name: r.name,
              folder: r.folderId && folderPath(p, r.folderId),
              method: r.request.method,
              url: r.request.url
            }))
          }))
        )
      } catch (e) {
        return fail(e)
      }
    }
  )

  server.registerTool(
    'create_project',
    { description: 'Create an empty project.', inputSchema: { name: z.string().min(1) } },
    async ({ name }) => {
      try {
        return text(mutate((s) => { const r = ops.createProject(s, name); return { store: r.store, result: { id: r.project.id, name: r.project.name } } }))
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'delete_project',
    { description: 'Delete a project and all its saved requests. Destructive.', inputSchema: { project: z.string().describe('Project id or name') } },
    async ({ project }) => {
      try {
        return text(mutate((s) => ({ store: ops.deleteProject(s, project), result: `Deleted project ${project}` })))
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'create_folder',
    {
      description: 'Create a folder inside a project, or inside another folder of that project when parent is given.',
      inputSchema: {
        project: z.string().describe('Project id or name'),
        name: z.string().min(1).describe('Name of the new folder (a single level, not a path)'),
        parent: z.string().optional().describe('Parent folder id or path like "Auth/Login". Omit for the project root')
      }
    },
    async ({ project, name, parent }) => {
      try {
        return text(
          mutate((s) => {
            const r = ops.createFolder(s, project, name, parent)
            return { store: r.store, result: { projectId: r.project.id, folderId: r.folder.id, path: folderPath(r.project, r.folder.id) } }
          })
        )
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'delete_folder',
    {
      description: 'Delete a folder with all its subfolders and every saved request inside them. Destructive.',
      inputSchema: {
        project: z.string().describe('Project id or name'),
        folder: z.string().describe('Folder id or path like "Auth/Login"')
      }
    },
    async ({ project, folder }) => {
      try {
        return text(mutate((s) => ({ store: ops.deleteFolder(s, project, folder), result: `Deleted folder ${folder}` })))
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'save_request',
    {
      description: 'Save a request into a project, optionally inside one of its folders. Creates the project when it does not exist and create_project_if_missing is true.',
      inputSchema: {
        project: z.string().describe('Project id or name'),
        folder: z.string().optional().describe('Folder id or path like "Auth/Login"; must exist (see create_folder). Omit for the project root'),
        name: z.string().min(1).describe('Name for the saved request'),
        ...requestShape,
        create_project_if_missing: z.boolean().default(true)
      }
    },
    async ({ project, folder, name, create_project_if_missing, ...req }) => {
      try {
        return text(
          mutate((s) => {
            const r = ops.saveRequest(s, project, name, toRequestData(req), { createProjectIfMissing: create_project_if_missing, folder })
            return { store: r.store, result: { projectId: r.project.id, projectName: r.project.name, requestId: r.saved.id } }
          })
        )
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'get_request',
    { description: 'Get a saved request in full.', inputSchema: { request_id: z.string() } },
    async ({ request_id }) => {
      try {
        const { project, saved } = ops.findRequest(deps.readStore(), request_id)
        return text({ project: project.name, folder: saved.folderId && folderPath(project, saved.folderId), id: saved.id, name: saved.name, request: saved.request })
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'update_request',
    {
      description: 'Change name and/or any request field of a saved request. Omitted fields are kept.',
      inputSchema: {
        request_id: z.string(),
        name: z.string().optional(),
        method: requestShape.method.unwrap().optional(),
        url: z.string().optional(),
        headers: requestShape.headers.unwrap().optional(),
        body: z.string().optional(),
        bodyType: requestShape.bodyType
      }
    },
    async ({ request_id, name, ...fields }) => {
      try {
        const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<RequestData>
        return text(mutate((s) => { const r = ops.updateRequest(s, request_id, { name, request: patch }); return { store: r.store, result: r.saved } }))
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'delete_request',
    { description: 'Delete one saved request. Destructive.', inputSchema: { request_id: z.string() } },
    async ({ request_id }) => {
      try {
        return text(mutate((s) => ({ store: ops.deleteRequest(s, request_id), result: `Deleted request ${request_id}` })))
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'send_request',
    {
      description: 'Execute an HTTP request via curl and return the response. Pass request_id to send a saved request, or the request fields inline. {{name}} placeholders are replaced with the global variables (see list_variables); unknown names are sent as-is and listed in undefinedVariables. Not stored in history.',
      inputSchema: { request_id: z.string().optional(), ...requestShape, url: requestShape.url.optional() }
    },
    async ({ request_id, ...inline }) => {
      try {
        let req: RequestData
        if (request_id) req = ops.findRequest(deps.readStore(), request_id).saved.request
        else if (inline.url) req = toRequestData({ ...inline, url: inline.url })
        else throw new Error('Provide request_id or url')
        const { request, missing } = applyVariables(req, deps.readStore().variables ?? [])
        return text(summarizeResponse(await deps.execute(request), missing))
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'import_curl',
    {
      description: 'Parse a curl command (e.g. copied from browser devtools). With project + name it is also saved; otherwise the parsed request is just returned.',
      inputSchema: {
        curl: z.string().min(1),
        project: z.string().optional().describe('Project id or name (created if missing)'),
        folder: z.string().optional().describe('Folder id or path like "Auth/Login"; must exist (see create_folder). Omit for the project root'),
        name: z.string().optional()
      }
    },
    async ({ curl, project, folder, name }) => {
      try {
        const request = parseCurl(curl)
        if (!project) return text({ request })
        if (!name) throw new Error('name is required when project is given')
        return text(
          mutate((s) => {
            const r = ops.saveRequest(s, project, name, request, { createProjectIfMissing: true, folder })
            return { store: r.store, result: { requestId: r.saved.id, projectId: r.project.id, request } }
          })
        )
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'list_variables',
    { description: 'List global variables (key, value, enabled). Use {{key}} in a request URL, header or body to insert the value.' },
    async () => {
      try { return text(deps.readStore().variables ?? []) } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'set_variable',
    {
      description: 'Create or update a global variable by key. Reference it as {{key}} in the URL, headers or body of any request. Keys may contain letters, digits, "_", "." and "-".',
      inputSchema: {
        key: z.string().min(1),
        value: z.string(),
        enabled: z.boolean().optional().describe('Defaults to true for new variables; unchanged on update when omitted')
      }
    },
    async ({ key, value, enabled }) => {
      try {
        return text(mutate((s) => { const r = ops.setVariable(s, key, value, enabled); return { store: r.store, result: r.variable } }))
      } catch (e) { return fail(e) }
    }
  )

  server.registerTool(
    'delete_variable',
    { description: 'Delete a global variable by key. Destructive.', inputSchema: { key: z.string() } },
    async ({ key }) => {
      try {
        return text(mutate((s) => ({ store: ops.deleteVariable(s, key), result: `Deleted variable ${key}` })))
      } catch (e) { return fail(e) }
    }
  )

  return server
}

export interface McpHttpHandle {
  port: number
  close: () => Promise<void>
}

function tokenOk(header: string | undefined, token: string): boolean {
  const m = /^Bearer (.+)$/.exec(header ?? '')
  if (!m) return false
  const a = Buffer.from(m[1])
  const b = Buffer.from(token)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/** Loopback-only streamable-HTTP MCP endpoint at /mcp, protected by a bearer token. */
export function startMcpHttp(deps: McpDeps, opts: { port: number; token: string }): Promise<McpHttpHandle> {
  const httpServer = http.createServer(async (req, res) => {
    const send = (code: number, msg: string): void => {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: msg }, id: null }))
    }
    // DNS-rebinding guard: only accept loopback Host headers.
    const host = (req.headers.host ?? '').replace(/:\d+$/, '')
    if (host !== '127.0.0.1' && host !== 'localhost') return send(403, 'Forbidden host')
    if (!tokenOk(req.headers.authorization, opts.token)) return send(401, 'Unauthorized')
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/mcp') return send(404, 'Not found')
    if (req.method !== 'POST') return send(405, 'Method not allowed')

    // Stateless: fresh server + transport per request.
    const server = createMcpServer(deps)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => { void transport.close(); void server.close() })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res)
    } catch (e) {
      if (!res.headersSent) send(500, e instanceof Error ? e.message : 'Internal error')
    }
  })

  return new Promise((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(opts.port, '127.0.0.1', () => {
      const addr = httpServer.address()
      const port = typeof addr === 'object' && addr ? addr.port : opts.port
      resolve({
        port,
        close: () => new Promise<void>((r) => { httpServer.closeAllConnections?.(); httpServer.close(() => r()) })
      })
    })
  })
}
