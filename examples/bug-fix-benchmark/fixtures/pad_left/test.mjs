import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pad_left } from './fix.mjs'

test('pad_left pads a shorter string', () => {
  assert.equal(pad_left('7', 3, '0'), '007')
})

test('pad_left returns string unchanged at exact width', () => {
  assert.equal(pad_left('abc', 3, '.'), 'abc')
})

test('pad_left returns string unchanged when already wider than width', () => {
  assert.equal(pad_left('abcdef', 3, '.'), 'abcdef')
})

test('pad_left handles a width of 0', () => {
  assert.equal(pad_left('x', 0, '.'), 'x')
})
