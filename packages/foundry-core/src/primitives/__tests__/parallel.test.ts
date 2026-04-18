// parallel uses Promise.allSettled. A failing child does not cancel siblings;
// the return is a keyed record whose keys are child ids, and values are
// Results.

import { describe, expect, test } from 'vitest'
import { parallel } from '.././parallel.ts'
import { step } from '.././step.ts'
import { passthrough } from '.././passthrough.ts'
import { run } from '../../engine/run.ts'
import { make_context } from '../../engine/context.ts'
import { default_hydration_registry, hydrate } from '../../serialization/hydrate.ts'
import { normalize_descriptor } from '../../serialization/describe.ts'
import type { Result } from '../../result.ts'

describe('parallel()', () => {
  test('runs children concurrently and collects a keyed record of Results', async () => {
    const fan = parallel('fan', [
      step('a', async () => 1),
      step('b', async () => 2),
    ])
    const r = await run(fan, undefined, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) {
      const out = r.value as Record<string, Result<unknown>>
      expect(out['a']).toEqual({ ok: true, value: 1 })
      expect(out['b']).toEqual({ ok: true, value: 2 })
    }
  })

  test('one child failing does not abort siblings; the keyed record holds both', async () => {
    const fan = parallel('fan', [
      step('ok_child', async () => 42),
      step('bad_child', async () => {
        throw new Error('down')
      }),
    ])
    const r = await run(fan, undefined, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) {
      const out = r.value as Record<string, Result<unknown>>
      expect(out['ok_child']?.ok).toBe(true)
      expect(out['bad_child']?.ok).toBe(false)
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const fan = parallel('rt', [passthrough('a'), passthrough('b')])
    const h = hydrate(fan.describe(), default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(fan.describe())
      )
    }
  })
})
