// checkpoint(): creates a git tag via ctx.git.tag at run time; errors
// cleanly with a typed error when the tree is dirty.

import { describe, expect, test } from 'vitest'
import { checkpoint } from './checkpoint.ts'
import { run } from '../engine/run.ts'
import { make_context, make_memory_git } from '../engine/context.ts'
import { default_hydration_registry, hydrate } from '../serialization/hydrate.ts'
import { normalize_descriptor } from '../serialization/describe.ts'

describe('checkpoint()', () => {
  test('creates a tag and returns the input unchanged', async () => {
    const git = make_memory_git()
    const ctx = make_context({ git })
    const c = checkpoint<string>('after_plan')
    const r = await run(c, 'state', ctx)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('state')
    expect(git.tags.map((t) => t.id)).toContain('after_plan')
  })

  test('fails cleanly with provider_error on a dirty tree', async () => {
    const git = make_memory_git()
    git.set_clean(false)
    const ctx = make_context({ git })
    const c = checkpoint<string>('after_plan')
    const r = await run(c, 'state', ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('provider_error')
  })

  test('round-trip is deep-equal through hydrate', () => {
    const c = checkpoint('after_plan')
    const h = hydrate(c.describe(), default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(c.describe())
      )
    }
  })
})
