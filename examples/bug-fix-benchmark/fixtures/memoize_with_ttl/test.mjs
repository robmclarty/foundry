import { test } from 'node:test'
import assert from 'node:assert/strict'
import { memoize_with_ttl } from './fix.mjs'

test('memoize_with_ttl returns fn output on first call', () => {
  const m = memoize_with_ttl((x) => x * 2, 50)
  assert.equal(m(3), 6)
})

test('memoize_with_ttl returns cached value within TTL', () => {
  let calls = 0
  const m = memoize_with_ttl((x) => { calls += 1; return x * 2 }, 50)
  m(3)
  m(3)
  m(3)
  assert.equal(calls, 1)
})

test('memoize_with_ttl re-invokes fn after TTL expires', async () => {
  let calls = 0
  const m = memoize_with_ttl((x) => { calls += 1; return x * 2 }, 50)
  m(3)
  await new Promise((resolve) => setTimeout(resolve, 80))
  m(3)
  assert.equal(calls, 2)
})

test('memoize_with_ttl caches different args separately', () => {
  let calls = 0
  const m = memoize_with_ttl((x) => { calls += 1; return x * 2 }, 50)
  m(1)
  m(2)
  m(1)
  m(2)
  assert.equal(calls, 2)
})
