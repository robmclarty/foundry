import { test } from 'node:test'
import assert from 'node:assert/strict'
import { make_emitter } from './fix.mjs'

test('once handler fires for a single emit', () => {
  const e = make_emitter()
  let calls = 0
  e.once('ping', () => { calls += 1 })
  e.emit('ping')
  assert.equal(calls, 1)
})

test('once handler does not fire a second time on subsequent emits', () => {
  const e = make_emitter()
  let calls = 0
  e.once('ping', () => { calls += 1 })
  e.emit('ping')
  e.emit('ping')
  e.emit('ping')
  assert.equal(calls, 1)
})

test('on handler keeps firing across emits', () => {
  const e = make_emitter()
  let calls = 0
  e.on('ping', () => { calls += 1 })
  e.emit('ping')
  e.emit('ping')
  assert.equal(calls, 2)
})

test('emit passes data to the handler', () => {
  const e = make_emitter()
  let received
  e.once('ping', (d) => { received = d })
  e.emit('ping', 42)
  assert.equal(received, 42)
})

test('once handler that re-emits does NOT fire itself re-entrantly', () => {
  const e = make_emitter()
  let calls = 0
  e.once('ping', () => {
    calls += 1
    if (calls < 5) e.emit('ping')
  })
  e.emit('ping')
  assert.equal(calls, 1)
})
