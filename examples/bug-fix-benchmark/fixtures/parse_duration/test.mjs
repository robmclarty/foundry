import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse_duration } from './fix.mjs'

test('parse_duration parses hours and minutes', () => {
  assert.equal(parse_duration('1h30m'), 5400)
})

test('parse_duration parses seconds only', () => {
  assert.equal(parse_duration('45s'), 45)
})

test('parse_duration parses hours only', () => {
  assert.equal(parse_duration('2h'), 7200)
})

test('parse_duration parses minutes only', () => {
  assert.equal(parse_duration('30m'), 1800)
})

test('parse_duration handles zero values', () => {
  assert.equal(parse_duration('0s'), 0)
})

test('parse_duration returns null on garbage input', () => {
  assert.equal(parse_duration('not-a-duration'), null)
})
