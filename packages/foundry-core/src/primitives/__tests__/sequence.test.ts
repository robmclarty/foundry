// Factory + round-trip + failure-mode tests for sequence. Asserts short-circuit
// behavior: a failing middle child prevents its successor from running, and
// the error names the failing child.

import { describe, expect, test } from 'vitest'
import { sequence } from '.././sequence.ts'
import { step } from '.././step.ts'
import { passthrough } from '.././passthrough.ts'
import { run } from '../../engine/run.ts'
import { make_context } from '../../engine/context.ts'
import { default_hydration_registry, hydrate } from '../../serialization/hydrate.ts'
import { normalize_descriptor } from '../../serialization/describe.ts'

describe('sequence()', () => {
  test('threads output→input through the children', async () => {
    const s = sequence<number, number>('pipe', [
      step('add1', async (n: number) => n + 1),
      step('mul2', async (n: number) => n * 2),
    ])
    const r = await run(s, 10, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe(22)
  })

  test('short-circuits on the first failing child', async () => {
    let third_ran = false
    const s = sequence<unknown, unknown>('pipe', [
      passthrough('first'),
      step('second', async () => {
        throw new Error('mid-fail')
      }),
      step('third', async () => {
        third_ran = true
        return 'unreachable'
      }),
    ])
    const r = await run(s, undefined, make_context())
    expect(third_ran).toBe(false)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('composite_child_failed')
      if (r.error.kind === 'composite_child_failed') {
        expect(r.error.child_id).toBe('second')
      }
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const s = sequence('roundtrip', [passthrough('a'), passthrough('b')])
    const hydrated = hydrate(s.describe(), default_hydration_registry())
    expect(hydrated.ok).toBe(true)
    if (hydrated.ok) {
      expect(normalize_descriptor(hydrated.value.describe())).toEqual(
        normalize_descriptor(s.describe())
      )
    }
  })

  test('construction with zero children throws', () => {
    expect(() => sequence('empty', [])).toThrow(/needs at least one child/)
  })
})
