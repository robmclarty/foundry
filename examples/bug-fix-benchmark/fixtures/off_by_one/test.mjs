import { test } from 'node:test'
import assert from 'node:assert/strict'
import { last_n } from './fix.mjs'

test('last_n returns the last n elements', () => {
  assert.deepEqual(last_n([1, 2, 3, 4, 5], 3), [3, 4, 5])
})

test('last_n(arr, 1) returns a single-element array', () => {
  assert.deepEqual(last_n([1, 2, 3], 1), [3])
})

test('last_n(arr, 0) returns the empty array', () => {
  assert.deepEqual(last_n([1, 2, 3], 0), [])
})
