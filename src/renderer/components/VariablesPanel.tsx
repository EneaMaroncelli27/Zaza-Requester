import React, { useState } from 'react'
import { Plus, Trash2, Braces, ChevronRight } from 'lucide-react'
import { useStore } from '../store/useStore'
import type { Variable } from '@shared/types'

export default function VariablesPanel() {
  const variables = useStore((s) => s.variables)
  const setVariables = useStore((s) => s.setVariables)
  const [open, setOpen] = useState(true)

  const update = (index: number, patch: Partial<Variable>) =>
    setVariables(variables.map((v, i) => (i === index ? { ...v, ...patch } : v)))
  const remove = (index: number) => setVariables(variables.filter((_, i) => i !== index))
  const add = () => setVariables([...variables, { key: '', value: '', enabled: true }])

  if (!open) {
    return (
      <div className="w-9 shrink-0 border-l border-hair bg-surface flex flex-col items-center py-3">
        <button
          onClick={() => setOpen(true)}
          className="text-ink-dim hover:text-ink transition-colors"
          title="Show variables"
        >
          <Braces size={16} />
        </button>
      </div>
    )
  }

  return (
    <div className="w-72 shrink-0 border-l border-hair bg-surface flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-3 py-3 border-b border-hair shrink-0">
        <div className="flex items-center gap-2 text-sm font-medium text-ink">
          <Braces size={14} className="text-ink-dim" />
          Variables
        </div>
        <button
          onClick={() => setOpen(false)}
          className="text-ink-dim hover:text-ink transition-colors"
          title="Hide variables"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      <p className="px-3 py-2 text-xs text-ink-dim border-b border-hair shrink-0">
        Use as <code className="font-mono text-ink">{'{{name}}'}</code> in the URL, headers or body.
      </p>

      <div className="flex-1 overflow-auto">
        {variables.length === 0 ? (
          <p className="text-slate-500 text-sm p-4">No variables yet.</p>
        ) : (
          variables.map((v, i) => (
            <div key={i} className="flex items-start gap-2 px-3 py-2 border-b border-slate-700/50">
              <input
                type="checkbox"
                checked={v.enabled}
                onChange={(e) => update(i, { enabled: e.target.checked })}
                className="accent-indigo-500 mt-1.5"
              />
              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <input
                  value={v.key}
                  onChange={(e) => update(i, { key: e.target.value })}
                  placeholder="name"
                  spellCheck={false}
                  className="w-full bg-transparent text-ink placeholder-slate-500 outline-none font-mono text-sm"
                />
                <input
                  value={v.value}
                  onChange={(e) => update(i, { value: e.target.value })}
                  placeholder="value"
                  spellCheck={false}
                  className="w-full bg-surface-2 border border-hair rounded px-2 py-1 text-sm text-ink placeholder-slate-500 outline-none focus:border-slate-500 font-mono"
                />
              </div>
              <button
                onClick={() => remove(i)}
                className="text-slate-500 hover:text-red-400 transition-colors mt-1.5"
                title="Delete variable"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))
        )}
      </div>

      <div className="p-3 border-t border-hair shrink-0">
        <button
          onClick={add}
          className="flex items-center gap-1.5 text-sm text-indigo-400 hover:text-indigo-300 transition-colors"
        >
          <Plus size={14} />
          Add variable
        </button>
      </div>
    </div>
  )
}
