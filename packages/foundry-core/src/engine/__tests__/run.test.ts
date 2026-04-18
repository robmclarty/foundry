// Engine behavior: event emission, abort handling, nested composites,
// schema violation → Result (not throw).

import { describe, expect, test } from 'vitest'
import { run } from '.././run.ts'
import { make_context } from '.././context.ts'
import { step } from '../../primitives/step.ts'
import { passthrough } from '../../primitives/passthrough.ts'
import { sequence } from '../../primitives/sequence.ts'
import { parallel } from '../../primitives/parallel.ts'
import { z } from 'zod'
import { infer_schema } from '../../schema/schema.ts'
import type { EngineEvent } from '../../types.ts'

describe('engine.run', () => {
  test('emits step_start and step_end for a leaf', async () => {
    const events: EngineEvent[] = []
    const ctx = make_context({ emit: (e) => events.push(e) })
    const r = await run(passthrough('noop'), 42, ctx)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe(42)
    const types = events.map((e) => e.type)
    expect(types).toContain('step_start')
    expect(types).toContain('step_end')
  })

  test('emits step_error when a step fails', async () => {
    const events: EngineEvent[] = []
    const ctx = make_context({ emit: (e) => events.push(e) })
    const failing = step('boom', async () => {
      throw new Error('kaboom')
    })
    const r = await run(failing, undefined, ctx)
    expect(r.ok).toBe(false)
    const error_events = events.filter((e) => e.type === 'step_error')
    expect(error_events.length).toBe(1)
  })

  test('schema violation surfaces as a Result, never a throw', async () => {
    const typed = step<number, number>(
      'times_two',
      async (n) => n * 2,
      {
        input_schema: infer_schema('n', z.number()),
        output_schema: infer_schema('n', z.number()),
      }
    )
    const ctx = make_context()
    const r = await run(typed, 'not-a-number' as unknown as number, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('schema_violation')
  })

  test('nested composite in composite in composite emits starts for every layer', async () => {
    const events: EngineEvent[] = []
    const ctx = make_context({ emit: (e) => events.push(e) })
    const inner = sequence('inner', [
      step('a', async (x: number) => x + 1),
      step('b', async (x: number) => x + 2),
    ])
    const mid = parallel('mid', [inner, passthrough('noop')])
    const outer = sequence('outer', [mid])
    const r = await run(outer, 10, ctx)
    expect(r.ok).toBe(true)
    const starts = events.filter((e) => e.type === 'step_start').map((e) => e.step_id)
    // Outer layers must precede inner layers; parallel siblings may interleave.
    expect(starts).toContain('outer')
    expect(starts).toContain('mid')
    expect(starts).toContain('inner')
    expect(starts).toContain('a')
    expect(starts).toContain('b')
    expect(starts).toContain('noop')
    expect(starts.indexOf('outer')).toBeLessThan(starts.indexOf('mid'))
    expect(starts.indexOf('mid')).toBeLessThan(starts.indexOf('inner'))
    expect(starts.indexOf('inner')).toBeLessThan(starts.indexOf('a'))
    expect(starts.indexOf('a')).toBeLessThan(starts.indexOf('b'))
  })

  test('returns UserAborted when started after abort', async () => {
    const controller = new AbortController()
    controller.abort('test')
    const ctx = make_context({ abort: controller.signal })
    const r = await run(passthrough('noop'), 42, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('user_aborted')
  })

  test('step throwing is captured as a provider_error', async () => {
    const ctx = make_context()
    // Use a raw step whose body throws outside the step()-wrapper's try.
    // Use step() — its own try/catch captures; engine's additional safety net
    // fires only for misbehaving custom steps.
    const bad = step('bad', async () => {
      throw new Error('surprise')
    })
    const r = await run(bad, undefined, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('provider_error')
      if (r.error.kind === 'provider_error') expect(r.error.provider).toBe('script')
    }
  })
})
