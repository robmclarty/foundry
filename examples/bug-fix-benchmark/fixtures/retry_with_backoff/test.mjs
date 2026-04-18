import { test } from 'node:test'
import assert from 'node:assert/strict'
import { retry_with_backoff } from './fix.mjs'

test('retry_with_backoff resolves on first-call success', async () => {
  let calls = 0
  const fn = async () => { calls += 1; return 'ok' }
  const out = await retry_with_backoff(fn, { max_attempts: 3, base_ms: 20 })
  assert.equal(out, 'ok')
  assert.equal(calls, 1)
})

test('retry_with_backoff succeeds on second attempt', async () => {
  let calls = 0
  const fn = async () => {
    calls += 1
    if (calls < 2) throw new Error('transient')
    return 'ok'
  }
  const out = await retry_with_backoff(fn, { max_attempts: 3, base_ms: 20 })
  assert.equal(out, 'ok')
  assert.equal(calls, 2)
})

test('retry_with_backoff exhausts all attempts then rethrows last error', async () => {
  let calls = 0
  const fn = async () => { calls += 1; throw new Error(`fail-${calls}`) }
  await assert.rejects(
    retry_with_backoff(fn, { max_attempts: 3, base_ms: 20 }),
    /fail-3/,
  )
  assert.equal(calls, 3)
})

test('retry_with_backoff waits approximately base_ms between first two attempts', async () => {
  let calls = 0
  const fn = async () => { calls += 1; throw new Error('nope') }
  const t0 = Date.now()
  await retry_with_backoff(fn, { max_attempts: 2, base_ms: 40 }).catch(() => {})
  const elapsed = Date.now() - t0
  assert.ok(elapsed >= 35, `expected >=35ms, got ${elapsed}`)
})
