import { app, BrowserWindow, ipcMain } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { MCP_IPC, type McpStatus } from '../../shared/mcp'
import { executeCurl } from '../curl'
import { readStore, writeStore } from '../store'
import { startMcpHttp, type McpHttpHandle } from './server'

interface Settings {
  enabled: boolean
  port: number
  token: string
}

const DEFAULT_PORT = 39217

const settingsPath = (): string => path.join(app.getPath('userData'), 'mcp.json')

function loadSettings(): Settings {
  try {
    const p = JSON.parse(fs.readFileSync(settingsPath(), 'utf-8')) as Partial<Settings>
    return {
      enabled: p.enabled === true,
      port: Number.isInteger(p.port) ? (p.port as number) : DEFAULT_PORT,
      token: p.token || crypto.randomBytes(24).toString('hex')
    }
  } catch {
    return { enabled: false, port: DEFAULT_PORT, token: crypto.randomBytes(24).toString('hex') }
  }
}

function saveSettings(s: Settings): void {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true })
  // Token is a credential: owner-only file.
  fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2), { encoding: 'utf-8', mode: 0o600 })
}

/** Owns the MCP endpoint lifecycle (off by default) and its IPC surface. */
export function registerMcp(getWindow: () => BrowserWindow | undefined): { stop: () => Promise<void> } {
  let settings = loadSettings()
  let handle: McpHttpHandle | null = null
  let lastError: string | undefined

  const status = (): McpStatus => ({
    enabled: settings.enabled,
    running: handle !== null,
    port: settings.port,
    url: `http://127.0.0.1:${settings.port}/mcp`,
    token: settings.token,
    error: lastError
  })

  const stop = async (): Promise<void> => {
    const h = handle
    handle = null
    await h?.close()
  }

  const start = async (): Promise<void> => {
    await stop()
    lastError = undefined
    try {
      handle = await startMcpHttp(
        {
          readStore,
          writeStore,
          execute: executeCurl,
          onStoreChanged: () => getWindow()?.webContents.send(MCP_IPC.ON_STORE_CHANGED)
        },
        { port: settings.port, token: settings.token }
      )
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e)
    }
  }

  ipcMain.handle(MCP_IPC.GET_STATUS, () => status())
  ipcMain.handle(MCP_IPC.SET_ENABLED, async (_e, enabled: boolean) => {
    settings = { ...settings, enabled }
    saveSettings(settings)
    if (enabled) await start()
    else { await stop(); lastError = undefined }
    return status()
  })
  ipcMain.handle(MCP_IPC.REGENERATE_TOKEN, async () => {
    settings = { ...settings, token: crypto.randomBytes(24).toString('hex') }
    saveSettings(settings)
    if (settings.enabled) await start()
    return status()
  })

  if (settings.enabled) void start()
  return { stop }
}
