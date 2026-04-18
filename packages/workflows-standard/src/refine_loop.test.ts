// refine_loop(): iterates a draft until `converged(output)` returns true.
// Covers convergence, iteration threading, and max-iterations termination.

import { describe, expect, test } from 'vitest'
import {
  default_hydration_registry,
  hydrate,
  make_context,
  normalize_descriptor,
  ok,
  run,
  step,
  type Step,
} from 'foundry-core'
import { refine_loop } from './refine_loop.ts'

describe('refine_loop()', () => {
  test('stops when `converged(output)` returns true', async () => {
    const initial = step<string, string>('initial', async (s: string) => s)
    const refiner = step<string, string>('refiner', async (s: string) => `${s}!`)
    const pipeline = refine_loop<string, string>('polish', {
      initial,
      refiner,
      converged: (draft: string) => draft.length >= 5,
      max_iterations: 10,
    })
    const r = await run(pipeline, 'hi', make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('hi!!!')
  })

  test('each iteration receives the prior output as input', async () => {
    const seen: string[] = []
    const initial = step<number, string>('initial', async (n: number) => `n=${n}`)
    const refiner = step<string, string>('refiner', async (s: string) => {
      seen.push(s)
      return `${s}+`
    })
    const pipeline = refine_loop<number, string>('thread', {
      initial,
      refiner,
      converged: (draft: string) => draft.length >= 6,
      max_iterations: 10,
    })
    await run(pipeline, 1, make_context())
    // First refiner call saw the initial output; each subsequent call saw
    // the prior refiner's output.
    expect(seen[0]).toBe('n=1')
    expect(seen[1]).toBe('n=1+')
  })

  test('max-iterations termination produces composite_child_failed', async () => {
    const initial = step<string, string>('initial', async (s: string) => s)
    const refiner = step<string, string>('refiner', async (s: string) => s)
    const pipeline = refine_loop<string, string>('stuck', {
      initial,
      refiner,
      converged: () => false,
      max_iterations: 3,
    })
    const r = await run(pipeline, 'x', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.cause.kind).toBe('schema_violation')
      if (r.error.cause.kind === 'schema_violation') {
        expect(r.error.cause.schema_name).toBe('refine_loop.max_iterations')
      }
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const initial = step<string, string>('initial', async (s: string) => s)
    const refiner = step<string, string>('refiner', async (s: string) => s)
    const pipeline = refine_loop<string, string>('rt_polish', {
      initial,
      refiner,
      converged: () => true,
      max_iterations: 5,
    })
    const registry = default_hydration_registry({
      factories: {
        refine_loop: (_desc) =>
          ok(
            refine_loop<string, string>('rt_polish', {
              initial: step<string, string>('initial', async (s) => s),
              refiner: step<string, string>('refiner', async (s) => s),
              converged: () => true,
              max_iterations: 5,
            }) as unknown as Step<unknown, unknown>
          ),
      },
      script_impls: {
        initial: async (s) => s,
        refiner: async (s) => s,
      },
    })
    const h = hydrate(pipeline.describe(), registry)
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(pipeline.describe())
      )
    }
  })
})
