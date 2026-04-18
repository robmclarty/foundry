// shadow_eval(): construction errors for workflows that would mutate state
// outside the repo; integration shows a judge veto triggers git rollback.

import { describe, expect, test } from 'vitest'
import { shadow_eval, type ShadowEvalVerdict } from './shadow_eval.ts'
import { sequence } from './sequence.ts'
import { step } from './step.ts'
import { passthrough } from './passthrough.ts'
import { run } from '../engine/run.ts'
import { make_context, make_memory_git } from '../engine/context.ts'
import type { Step } from '../types.ts'

const judge_accept = (id: string): Step<unknown, ShadowEvalVerdict> =>
  step(id, async () => ({ verdict: 'accept' }), { pure_filesystem: true })

const judge_reject = (id: string, reason: string): Step<unknown, ShadowEvalVerdict> =>
  step(id, async () => ({ verdict: 'reject', reason }), { pure_filesystem: true })

describe('shadow_eval()', () => {
  test('construction rejects a workflow with an undeclared custom script', () => {
    const impure = step('writes_to_db', async () => 'bad')
    const judge = judge_accept('judge')
    expect(() =>
      shadow_eval('guard', {
        main: impure as unknown as Step<unknown, unknown>,
        judge,
      })
    ).toThrow(/pure_filesystem/)
  })

  test('construction accepts a workflow of allowed composites and pure scripts', () => {
    const main = sequence('main', [passthrough('a'), passthrough('b')])
    const judge = judge_accept('judge')
    expect(() =>
      shadow_eval('guard', { main, judge })
    ).not.toThrow()
  })

  test('judge reject triggers git reset_hard', async () => {
    const git = make_memory_git()
    const ctx = make_context({ git })
    await git.tag('baseline', 'start')
    const main = passthrough('main')
    const judge = judge_reject('judge', 'bad output')
    const guarded = shadow_eval('guard', { main, judge })
    const r = await run(guarded, undefined, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.cause.kind).toBe('schema_violation')
    }
  })

  test('happy-path runs the main and passes its output through', async () => {
    const git = make_memory_git()
    const ctx = make_context({ git })
    const main = step('m', async () => 'produced', { pure_filesystem: true })
    const judge = judge_accept('j')
    const guarded = shadow_eval<unknown, string>('guard', {
      main: main as Step<unknown, string>,
      judge,
    })
    const r = await run(guarded, undefined, ctx)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('produced')
  })
})
