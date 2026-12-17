import { test, expect } from 'bun:test'
import { debounce } from './debounce'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('collapses rapid calls into one trailing call', async () => {
  let n = 0
  const d = debounce(() => { n++ }, 30)
  d(); d(); d()
  expect(n).toBe(0)
  await sleep(60)
  expect(n).toBe(1)
})

test('flush runs a pending call immediately and only once', async () => {
  let n = 0
  const d = debounce(() => { n++ }, 30)
  d()
  d.flush()
  expect(n).toBe(1)
  await sleep(60)
  expect(n).toBe(1)
})

test('flush with nothing pending does nothing', () => {
  let n = 0
  const d = debounce(() => { n++ }, 30)
  d.flush()
  expect(n).toBe(0)
})

test('pending reflects whether a call is scheduled', async () => {
  const d = debounce(() => {}, 20)
  expect(d.pending()).toBe(false)
  d()
  expect(d.pending()).toBe(true)
  await sleep(50)
  expect(d.pending()).toBe(false)
})
