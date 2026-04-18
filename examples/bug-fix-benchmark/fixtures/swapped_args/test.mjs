import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safe_divide } from './fix.mjs'

test('safe_divide(10, 2) === 5', () => {
  assert.equal(safe_divide(10, 2), 5)
})

test('safe_divide(-6, 3) === -2', () => {
  assert.equal(safe_divide(-6, 3), -2)
})

test('safe_divide(7, 2) === 3.5', () => {
  assert.equal(safe_divide(7, 2), 3.5)
})
