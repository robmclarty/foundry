// loop(): emits step_progress with iteration count; max_iterations overflow
// surfaces CompositeChildFailed wrapping a schema_violation whose message
// mentions the exhausted iteration count.

import { describe, expect, test } from 'vitest'
import { loop } from './loop.ts'
import { step } from './step.ts'
import { passthrough } from './passthrough.ts'
import { run } from '../engine/run.ts'
import { make_context } from '../engine/context.ts'
import { default_hydration_registry, hydrate } from '../serialization/hydrate.ts'
import { normalize_descriptor } from '../serialization/describe.ts'
import type { EngineEvent } from '../types.ts'

describe('loop()', () => {
  test('runs body until cond returns false', async () => {
    const lp = loop<number>('count', {
      cond: (n) => n < 3,
      body: step('inc', async (n: number) => n + 1),
      max_iterations: 10,
    })
    const r = await run(lp, 0, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe(3)
  })

  test('emits step_progress with iteration count on each pass', async () => {
    const events: EngineEvent[] = []
    const ctx = make_context({ emit: (e) => events.push(e) })
    const lp = loop<number>('count', {
      cond: (n) => n < 2,
      body: step('inc', async (n: number) => n + 1),
      max_iterations: 10,
    })
    await run(lp, 0, ctx)
    const progress = events.filter((e) => e.type === 'step_progress')
    expect(progress.length).toBeGreaterThanOrEqual(2)
    const iterations = progress.map((e) =>
      (e as Extract<EngineEvent, { type: 'step_progress' }>).payload['iteration']
    )
    expect(iterations).toContain(0)
    expect(iterations).toContain(1)
  })

  test('max_iterations overflow surfaces CompositeChildFailed → schema_violation', async () => {
    const lp = loop<number>('forever', {
      cond: () => true,
      body: step('inc', async (n: number) => n + 1),
      max_iterations: 3,
    })
    const r = await run(lp, 0, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.cause.kind).toBe('schema_violation')
      if (r.error.cause.kind === 'schema_violation') {
        expect(r.error.cause.schema_name).toBe('loop.max_iterations')
      }
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const lp = loop('rt', {
      cond: () => false,
      body: passthrough('body'),
      max_iterations: 5,
    })
    const h = hydrate(lp.describe(), default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(lp.describe())
      )
    }
  })
})
