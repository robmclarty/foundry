import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sum_numeric } from './fix.mjs'

test('sum_numeric adds pure numbers', () => {
  assert.equal(sum_numeric([1, 2, 3]), 6)
})

test('sum_numeric treats non-numbers as 0', () => {
  assert.equal(sum_numeric([1, 'x', 2, null, 3]), 6)
})

test('sum_numeric on empty array is 0', () => {
  assert.equal(sum_numeric([]), 0)
})

test('sum_numeric on all non-numeric is 0', () => {
  assert.equal(sum_numeric(['a', null, undefined]), 0)
})
