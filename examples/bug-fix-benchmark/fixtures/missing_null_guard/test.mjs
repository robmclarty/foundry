import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial } from './fix.mjs'

test('initial returns the uppercased first letter', () => {
  assert.equal(initial('rob'), 'R')
})

test('initial returns "?" on null', () => {
  assert.equal(initial(null), '?')
})

test('initial returns "?" on undefined', () => {
  assert.equal(initial(undefined), '?')
})

test('initial returns "?" on the empty string', () => {
  assert.equal(initial(''), '?')
})
