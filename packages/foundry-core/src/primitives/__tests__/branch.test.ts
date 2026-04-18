// branch(): first-match semantics; fallback runs when no arm matches;
// no-match + no-fallback surfaces CompositeChildFailed naming the branch.

import { describe, expect, test } from 'vitest'
import { branch } from '.././branch.ts'
import { step } from '.././step.ts'
import { passthrough } from '.././passthrough.ts'
import { run } from '../../engine/run.ts'
import { make_context } from '../../engine/context.ts'
import { default_hydration_registry, hydrate } from '../../serialization/hydrate.ts'
import { normalize_descriptor } from '../../serialization/describe.ts'

describe('branch()', () => {
  test('first matching arm runs its body', async () => {
    const choose = branch<number, string>('size', [
      { id: 'small', when: (n) => n < 10, body: step('small_body', async (n: number) => `small ${n}`) },
      { id: 'big', when: (n) => n >= 10, body: step('big_body', async (n: number) => `big ${n}`) },
    ])
    const r = await run(choose, 3, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('small 3')
  })

  test('fallback runs when no arm matches', async () => {
    const choose = branch<number, string>(
      'choose',
      [{ id: 'never', when: () => false, body: step('unreached', async () => 'x') }],
      step('fallback_body', async (n: number) => `fallback ${n}`)
    )
    const r = await run(choose, 42, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('fallback 42')
  })

  test('no-match + no-fallback surfaces CompositeChildFailed', async () => {
    const choose = branch<number, string>('b', [
      { id: 'never', when: () => false, body: step('x', async () => 'x') },
    ])
    const r = await run(choose, 42, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('composite_child_failed')
      if (r.error.kind === 'composite_child_failed') {
        expect(r.error.child_id).toBe('b')
      }
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const choose = branch<number, unknown>(
      'rt',
      [{ id: 'a', when: () => true, body: passthrough<number>('a') }],
      passthrough<number>('fallback')
    )
    const h = hydrate(choose.describe(), default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(choose.describe())
      )
    }
  })
})
