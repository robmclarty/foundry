import { test } from 'node:test'
import assert from 'node:assert/strict'
import { insertion_index } from './fix.mjs'

test('insertion_index finds mid-array slot', () => {
  assert.equal(insertion_index([1, 3, 5, 7], 4), 2)
})

test('insertion_index returns 0 for target below all elements', () => {
  assert.equal(insertion_index([1, 3, 5], 0), 0)
})

test('insertion_index returns arr.length for target above all elements', () => {
  assert.equal(insertion_index([1, 3, 5], 99), 3)
})

test('insertion_index returns leftmost slot on equality', () => {
  assert.equal(insertion_index([1, 2, 2, 2, 3], 2), 1)
})

test('insertion_index returns 0 on empty input', () => {
  assert.equal(insertion_index([], 5), 0)
})
