import { test } from 'node:test'
import assert from 'node:assert/strict'
import { all_above } from './fix.mjs'

test('all_above is true when every element exceeds the threshold', () => {
  assert.equal(all_above([3, 4, 5], 2), true)
})

test('all_above is false when an element equals the threshold', () => {
  assert.equal(all_above([3, 4, 5], 3), false)
})

test('all_above is false when an element is below the threshold', () => {
  assert.equal(all_above([3, 4, 1], 2), false)
})

test('all_above is true on the empty array', () => {
  assert.equal(all_above([], 0), true)
})
