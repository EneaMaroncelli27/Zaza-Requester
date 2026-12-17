import React, { useEffect, useState } from 'react'
import { X, Copy, Check, RefreshCw } from 'lucide-react'
import type { McpStatus } from '@shared/mcp'

function CopyBlock({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-slate-400">{label}</span>
        <button
          onClick={() => {
            void navigator.clipboard.writeText(value)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
          className="flex items-center gap-1 text-xs text-slate-400 hover:text-indigo-400 transition-colors"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200 font-mono whitespace-pre-wrap break-all">{value}</pre>
    </div>
  )
}

export default function McpModal({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<McpStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void window.api.mcpStatus().then(setStatus)
  }, [])

  const run = async (fn: () => Promise<McpStatus>): Promise<void> => {
    setBusy(true)
    try { setStatus(await fn()) } finally { setBusy(false) }
  }

  const cliCmd = status
    ? `claude mcp add --transport http zaza-requester ${status.url} --header "Authorization: Bearer ${status.token}"`
    : ''
  const jsonCfg = status
    ? JSON.stringify(
        { mcpServers: { 'zaza-requester': { type: 'http', url: status.url, headers: { Authorization: `Bearer ${status.token}` } } } },
        null,
        2
      )
    : ''

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="w-[560px] max-h-[85vh] overflow-auto bg-slate-800 border border-slate-600 rounded-lg p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center mb-4">
          <h2 className="flex-1 text-sm font-bold text-slate-100">Agent access (MCP)</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-100"><X size={16} /></button>
        </div>

        {!status ? null : (
          <>
            <label className="flex items-center gap-2 mb-1 text-sm text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={status.enabled}
                disabled={busy}
                onChange={(e) => void run(() => window.api.mcpSetEnabled(e.target.checked))}
              />
              Allow agents to connect
            </label>
            <p className="text-xs mb-4">
              {status.error ? (
                <span className="text-red-400">Failed to start: {status.error}</span>
              ) : status.running ? (
                <span className="text-emerald-400">Listening on {status.url} (localhost only)</span>
              ) : (
                <span className="text-slate-500">Off. Nothing is listening.</span>
              )}
            </p>

            {status.enabled && (
              <>
                <p className="text-xs text-slate-400 mb-3">
                  Agents can list/create projects, save, edit, delete and send requests, and import cURL.
                  Anyone with the token can do this, so keep it private.
                </p>
                <CopyBlock label="Claude Code" value={cliCmd} />
                <CopyBlock label="Other clients (JSON config)" value={jsonCfg} />
                <button
                  disabled={busy}
                  onClick={() => void run(() => window.api.mcpRegenerateToken())}
                  className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-amber-400 transition-colors"
                >
                  <RefreshCw size={12} /> Regenerate token (disconnects existing agents)
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
