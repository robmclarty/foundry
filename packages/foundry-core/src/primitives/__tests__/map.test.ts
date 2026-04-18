// map(): index-aligned array of Results; partial failure preserves order.

import { describe, expect, test } from 'vitest'
import { map } from '.././map.ts'
import { step } from '.././step.ts'
import { passthrough } from '.././passthrough.ts'
import { run } from '../../engine/run.ts'
import { make_context } from '../../engine/context.ts'
import { default_hydration_registry, hydrate } from '../../serialization/hydrate.ts'
import { normalize_descriptor } from '../../serialization/describe.ts'

describe('map()', () => {
  test('runs body once per element', async () => {
    const shout = map<readonly string[], string, string>('shout', {
      over: (xs) => xs,
      body: step('up', async (s: string) => s.toUpperCase()),
    })
    const r = await run(shout, ['hi', 'there'] as const, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value[0]).toEqual({ ok: true, value: 'HI' })
      expect(r.value[1]).toEqual({ ok: true, value: 'THERE' })
    }
  })

  test('partial failure preserves index alignment', async () => {
    const over = map<readonly number[], number, number>('part', {
      over: (xs) => xs,
      body: step('half', async (n: number) => {
        if (n === 1) throw new Error('nope')
        return n * 10
      }),
    })
    const r = await run(over, [0, 1, 2] as const, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value[0]?.ok).toBe(true)
      expect(r.value[1]?.ok).toBe(false)
      expect(r.value[2]?.ok).toBe(true)
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const m = map('rt', { over: () => [], body: passthrough('body') })
    const h = hydrate(m.describe(), default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(m.describe())
      )
    }
  })
})
