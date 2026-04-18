// Abort behavior: a long-running step respects ctx.abort within 5 seconds,
// resolves to UserAborted, and does not leak zombie promises.

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { run } from '.././run.ts'
import { make_context } from '.././context.ts'
import { step } from '../../primitives/step.ts'
import { err } from '../../result.ts'
import { user_aborted } from '../../errors.ts'

const zombie_rejections: unknown[] = []
const on_unhandled = (reason: unknown): void => {
  zombie_rejections.push(reason)
}

beforeAll(() => {
  process.on('unhandledRejection', on_unhandled)
})

afterAll(() => {
  process.off('unhandledRejection', on_unhandled)
})

describe('abort propagation', () => {
  test('long-running step resolves to UserAborted within 5s after abort()', async () => {
    const controller = new AbortController()
    const ctx = make_context({ abort: controller.signal })
    const long_step = step('long', async (_: undefined, inner_ctx) => {
      // Wait up to 10s but honor the abort signal by polling.
      const deadline = Date.now() + 10_000
      while (Date.now() < deadline) {
        if (inner_ctx.abort.aborted) {
          return err(user_aborted({ step_id: 'long', phase: 'run', reason: 'user-cancelled' }))
        }
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      return 'should-not-reach'
    })

    // Kick off the run; abort after 50ms.
    const running = run(long_step, undefined, ctx)
    setTimeout(() => controller.abort('test'), 50)

    const t0 = Date.now()
    const r = await running
    const elapsed = Date.now() - t0

    expect(controller.signal.aborted).toBe(true)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('user_aborted')
    expect(elapsed).toBeLessThan(5000)
  })

  test('no zombie promise rejections accumulated across abort tests', async () => {
    // Tick one event loop so any deferred rejections surface.
    await new Promise((resolve) => setImmediate(resolve))
    expect(zombie_rejections).toEqual([])
  })
})
