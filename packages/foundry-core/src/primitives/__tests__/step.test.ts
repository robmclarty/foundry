// Factory + round-trip + failure-mode tests for the `step` (script leaf) primitive.

import { describe, expect, test } from 'vitest'
import { step } from '.././step.ts'
import { run } from '../../engine/run.ts'
import { make_context } from '../../engine/context.ts'
import { default_hydration_registry, hydrate } from '../../serialization/hydrate.ts'
import { normalize_descriptor } from '../../serialization/describe.ts'

describe('step()', () => {
  test('factory returns a script-kind Step that executes its body', async () => {
    const upper = step<string, string>('upper', async (s) => s.toUpperCase())
    expect(upper.kind).toBe('script')
    const r = await run(upper, 'hello', make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('HELLO')
  })

  test('round-trip via hydrate preserves the normalized descriptor', () => {
    const noop = step('the_noop', async (x: number) => x)
    const reg = default_hydration_registry({
      script_impls: { the_noop: async (x) => x as number },
    })
    const hydrated = hydrate(noop.describe(), reg)
    expect(hydrated.ok).toBe(true)
    if (hydrated.ok) {
      expect(normalize_descriptor(hydrated.value.describe())).toEqual(
        normalize_descriptor(noop.describe())
      )
    }
  })

  test('throwing body is caught and surfaced as a provider_error', async () => {
    const boom = step('boom', async () => {
      throw new Error('kaboom')
    })
    const r = await run(boom, undefined, make_context())
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('provider_error')
      if (r.error.kind === 'provider_error') {
        expect(r.error.provider).toBe('script')
        expect(r.error.message).toBe('kaboom')
      }
    }
  })
})
