import { test } from 'node:test'
import assert from 'node:assert/strict'
import { word_count } from './fix.mjs'

test('word_count counts simple space-separated words', () => {
  assert.equal(word_count('hello world'), 2)
})

test('word_count returns 0 for the empty string', () => {
  assert.equal(word_count(''), 0)
})

test('word_count returns 0 for whitespace-only strings', () => {
  assert.equal(word_count('   \t\n  '), 0)
})

test('word_count ignores leading and trailing whitespace', () => {
  assert.equal(word_count('  hello world  '), 2)
})

test('word_count treats tabs and multiple spaces as one separator', () => {
  assert.equal(word_count('a\tb  c'), 3)
})
