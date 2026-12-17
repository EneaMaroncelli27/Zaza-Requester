export const MCP_IPC = {
  GET_STATUS: 'mcp:status',
  SET_ENABLED: 'mcp:set-enabled',
  REGENERATE_TOKEN: 'mcp:regen-token',
  ON_STORE_CHANGED: 'store:changed'
} as const

export interface McpStatus {
  enabled: boolean
  running: boolean
  port: number
  url: string
  token: string
  error?: string
}
