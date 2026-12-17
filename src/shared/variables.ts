import type { RequestData, Variable } from './types'

const VAR_RE = /\{\{\s*([\w.-]+)\s*\}\}/g

/**
 * Resolve `{{name}}` placeholders in the parts of a request that are actually
 * sent (URL, enabled headers, body unless bodyType is 'none'). Returns a new
 * request plus the de-duplicated names that had no enabled variable.
 * Single pass: substituted values are never expanded again.
 */
export function applyVariables(
  req: RequestData,
  vars: Variable[]
): { request: RequestData; missing: string[] } {
  const map = new Map<string, string>()
  for (const v of vars) {
    if (v.enabled && v.key && !map.has(v.key)) map.set(v.key, v.value)
  }

  const missing: string[] = []
  // Function replacer: a string replacement would interpret `$&`, `$1` etc. in values.
  const sub = (text: string): string =>
    text.replace(VAR_RE, (match, name: string) => {
      const value = map.get(name)
      if (value === undefined) {
        if (!missing.includes(name)) missing.push(name)
        return match
      }
      return value
    })

  const request: RequestData = {
    ...req,
    url: sub(req.url),
    headers: req.headers.map((h) =>
      h.enabled ? { ...h, key: sub(h.key), value: sub(h.value) } : { ...h }
    ),
    body: req.bodyType === 'none' ? req.body : sub(req.body)
  }
  return { request, missing }
}
