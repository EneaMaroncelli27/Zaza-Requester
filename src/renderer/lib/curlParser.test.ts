// src/renderer/lib/curlParser.test.ts
import { test, expect } from 'bun:test'
import { parseCurl } from './curlParser'

test('parses --data-raw using bash ANSI-C ($\'...\') quoting with embedded spaces', () => {
  const cmd = `curl 'https://example.com/api' -X POST -H 'content-type: application/json' --data-raw $'{"a":"utente 456","b":true}'`
  const result = parseCurl(cmd)
  expect(JSON.parse(result.body)).toEqual({ a: 'utente 456', b: true })
  expect(result.bodyType).toBe('json')
})

test('decodes ANSI-C escapes inside $\'...\' (quotes, hex, newline)', () => {
  const cmd = `curl 'https://example.com/api' --data-raw $'{"name":"Giosu\\xe8","note":"line1\\nline2","q":"say \\"hi\\""}'`
  const result = parseCurl(cmd)
  expect(result.body).toContain('Giosuè')
  expect(result.body).toContain('line1\nline2')
  expect(result.body).toContain('say "hi"')
})
