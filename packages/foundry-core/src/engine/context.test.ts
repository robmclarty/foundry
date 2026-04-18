// Scoped-child-context behavior. A child composite writing to ctx.extensions
// does not mutate the parent; the child budget is independent; the logger
// gains the child's id as a prefix; abort on the parent propagates to the
// child.

import { describe, expect, test } from 'vitest'
import { make_budget, make_context, make_logger, make_memory_git, scope_child } from './context.ts'
import { step_id } from '../brands.ts'

describe('scope_child', () => {
  test('child extensions do not leak to the parent', () => {
    const parent = make_context()
    const child = scope_child(parent, { id: step_id('c') })
    ;(child.extensions as Record<string, unknown>)['scratch'] = 1
    expect(Object.keys(parent.extensions)).toEqual([])
  })

  test('child budget is independent of parent usage', () => {
    const parent = make_context({ budget: make_budget({ tokens: 100 }) })
    const child = scope_child(parent, { id: step_id('c') })
    child.budget.record({ tokens: 10 })
    expect(child.budget.used.tokens).toBe(10)
    expect(parent.budget.used.tokens).toBe(0)
  })

  test('child budget limits are bounded by parent', () => {
    const parent_budget = make_budget({ tokens: 100 })
    const child_budget = parent_budget.child({ tokens: 1000 })
    expect(child_budget.limit.tokens).toBe(100)
  })

  test('child logger id is prefixed with the child step id', () => {
    let captured = ''
    const logger = make_logger('root', (e) => {
      captured = e.logger_id
    })
    const parent = make_context({ logger })
    const child = scope_child(parent, { id: step_id('plan') })
    child.logger.log('info', 'hi')
    expect(captured).toBe('root.plan')
  })

  test('parent abort propagates to child', () => {
    const controller = new AbortController()
    const parent = make_context({ abort: controller.signal })
    const child = scope_child(parent, { id: step_id('c') })
    expect(child.abort.aborted).toBe(false)
    controller.abort('test')
    expect(child.abort.aborted).toBe(true)
  })

  test('already-aborted parent produces an aborted child', () => {
    const controller = new AbortController()
    controller.abort('already')
    const parent = make_context({ abort: controller.signal })
    const child = scope_child(parent, { id: step_id('c') })
    expect(child.abort.aborted).toBe(true)
  })
})

describe('budget', () => {
  test('record accumulates and check flags overage', () => {
    const b = make_budget({ tokens: 10 })
    b.record({ tokens: 5 })
    expect(b.check().ok).toBe(true)
    b.record({ tokens: 6 })
    const c = b.check()
    expect(c.ok).toBe(false)
    if (!c.ok) expect(c.reason).toMatch(/tokens/)
  })

  test('empty limit never fails', () => {
    const b = make_budget({})
    b.record({ tokens: 1000000 })
    expect(b.check().ok).toBe(true)
  })
})

describe('make_memory_git', () => {
  test('tag is recorded when the tree is clean', async () => {
    const git = make_memory_git()
    const r = await git.tag('v1', 'first')
    expect(r.ok).toBe(true)
    expect(git.tags.length).toBe(1)
    expect(git.tags[0]).toEqual({ id: 'v1', message: 'first' })
  })

  test('tag fails cleanly when the tree is dirty', async () => {
    const git = make_memory_git()
    git.set_clean(false)
    const r = await git.tag('v1')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('provider_error')
  })

  test('reset_hard moves HEAD', async () => {
    const git = make_memory_git()
    await git.tag('baseline')
    const r = await git.reset_hard('baseline')
    expect(r.ok).toBe(true)
    const head = await git.head()
    expect(head.ok).toBe(true)
    if (head.ok) expect(head.value).toBe('baseline')
  })
})
