import { test } from 'node:test'
import assert from 'node:assert/strict'
import { group_by_key } from './fix.mjs'

test('group_by_key groups items by computed key', () => {
  const out = group_by_key([1, 2, 3, 4], (n) => (n % 2 === 0 ? 'even' : 'odd'))
  assert.deepEqual(out.even, [2, 4])
  assert.deepEqual(out.odd, [1, 3])
})

test('group_by_key handles empty input', () => {
  const out = group_by_key([], (x) => x)
  assert.deepEqual(Object.keys(out), [])
})

test('group_by_key handles a key named "__proto__"', () => {
  const out = group_by_key(['a', 'b'], () => '__proto__')
  assert.deepEqual(out['__proto__'], ['a', 'b'])
})

test('group_by_key does not inherit Object.prototype members', () => {
  const out = group_by_key([1], () => 'x')
  assert.equal(Object.getPrototypeOf(out), null)
})
