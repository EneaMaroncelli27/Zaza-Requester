import { test, expect } from 'bun:test'
import { applyVariables } from './variables'
import type { RequestData, Variable } from './types'

const v = (key: string, value: string, enabled = true): Variable => ({ key, value, enabled })

const req = (over: Partial<RequestData> = {}): RequestData => ({
  method: 'POST',
  url: '',
  headers: [],
  body: '',
  bodyType: 'json',
  ...over
})

test('replaces in url, header key, header value and body', () => {
  const r = req({
    url: 'https://{{host}}/x',
    headers: [{ key: '{{hk}}', value: 'Bearer {{token}}', enabled: true }],
    body: '{"a":"{{token}}"}'
  })
  const { request, missing } = applyVariables(r, [
    v('host', 'api.test'),
    v('hk', 'Authorization'),
    v('token', 'abc')
  ])
  expect(request.url).toBe('https://api.test/x')
  expect(request.headers[0]).toEqual({ key: 'Authorization', value: 'Bearer abc', enabled: true })
  expect(request.body).toBe('{"a":"abc"}')
  expect(missing).toEqual([])
})

test('allows whitespace inside braces', () => {
  const { request } = applyVariables(req({ url: '{{ token }}' }), [v('token', 'abc')])
  expect(request.url).toBe('abc')
})

test('replaces a repeated name everywhere', () => {
  const { request } = applyVariables(req({ url: '{{a}}/{{a}}' }), [v('a', 'x')])
  expect(request.url).toBe('x/x')
})

test('disabled variable is not applied and is reported missing', () => {
  const { request, missing } = applyVariables(req({ url: '{{token}}' }), [v('token', 'abc', false)])
  expect(request.url).toBe('{{token}}')
  expect(missing).toEqual(['token'])
})

test('unknown name stays literal and is reported once', () => {
  const { request, missing } = applyVariables(req({ url: '{{nope}}', body: '{{nope}}' }), [])
  expect(request.url).toBe('{{nope}}')
  expect(request.body).toBe('{{nope}}')
  expect(missing).toEqual(['nope'])
})

test('value with $ sequences is inserted literally', () => {
  const { request } = applyVariables(req({ url: '{{a}}' }), [v('a', '$&-$1')])
  expect(request.url).toBe('$&-$1')
})

test('substituted value is not expanded again', () => {
  const { request } = applyVariables(req({ url: '{{a}}' }), [v('a', '{{b}}'), v('b', 'nope')])
  expect(request.url).toBe('{{b}}')
})

test('first enabled duplicate key wins', () => {
  const { request } = applyVariables(req({ url: '{{a}}' }), [v('a', 'off', false), v('a', 'one'), v('a', 'two')])
  expect(request.url).toBe('one')
})

test('variable with empty key is ignored', () => {
  const { request, missing } = applyVariables(req({ url: '{{a}}' }), [v('', 'x')])
  expect(request.url).toBe('{{a}}')
  expect(missing).toEqual(['a'])
})

test('disabled header is untouched and does not report missing', () => {
  const { request, missing } = applyVariables(
    req({ headers: [{ key: 'X', value: '{{nope}}', enabled: false }] }),
    []
  )
  expect(request.headers[0].value).toBe('{{nope}}')
  expect(missing).toEqual([])
})

test('body is not scanned when bodyType is none', () => {
  const { missing } = applyVariables(req({ bodyType: 'none', body: '{{nope}}' }), [])
  expect(missing).toEqual([])
})

test('does not mutate the input request', () => {
  const r = req({ url: '{{a}}', headers: [{ key: 'k', value: '{{a}}', enabled: true }] })
  const copy = JSON.parse(JSON.stringify(r))
  applyVariables(r, [v('a', 'x')])
  expect(r).toEqual(copy)
})
