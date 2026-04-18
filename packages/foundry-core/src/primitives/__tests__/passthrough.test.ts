import { describe, expect, test } from 'vitest'
import { passthrough } from '.././passthrough.ts'
import { run } from '../../engine/run.ts'
import { make_context } from '../../engine/context.ts'
import { default_hydration_registry, hydrate } from '../../serialization/hydrate.ts'
import { normalize_descriptor } from '../../serialization/describe.ts'

describe('passthrough()', () => {
  test('returns the input unchanged', async () => {
    const r = await run(passthrough<number>('noop'), 42, make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe(42)
  })

  test('round-trip is deep-equal after hydrate', () => {
    const p = passthrough('noop')
    const hydrated = hydrate(p.describe(), default_hydration_registry())
    expect(hydrated.ok).toBe(true)
    if (hydrated.ok) {
      expect(normalize_descriptor(hydrated.value.describe())).toEqual(
        normalize_descriptor(p.describe())
      )
    }
  })
})
