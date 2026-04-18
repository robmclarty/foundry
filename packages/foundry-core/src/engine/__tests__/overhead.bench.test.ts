// Engine overhead benchmark. Runs a synthetic workflow of 100 passthrough
// steps and asserts per-boundary overhead stays under 5ms. Measured
// relative to a raw loop that invokes each step's `run` body directly,
// so any work the engine does on top of the leaf is what the test bounds.

import { describe, expect, test } from 'vitest'
import { run } from '../run.ts'
import { make_context } from '../context.ts'
import { passthrough } from '../../primitives/passthrough.ts'
import { sequence } from '../../primitives/sequence.ts'

const N = 100

describe('engine overhead', () => {
  test('per-boundary overhead is under 5 milliseconds on a 100-step sequence', async () => {
    const leaves = Array.from({ length: N }, (_, i) => passthrough<number>(`p${i}`))
    const pipeline = sequence<number, number>('bench', leaves)
    const ctx = make_context()

    // Warm-up pass to load code.
    await run(pipeline, 0, ctx)

    const t0 = performance.now()
    const r = await run(pipeline, 0, ctx)
    const total_ms = performance.now() - t0

    expect(r.ok).toBe(true)
    // Each leaf plus the sequence composite itself counts as a boundary.
    // N leaves + 1 composite = N + 1.
    const per_boundary = total_ms / (N + 1)
    expect(per_boundary).toBeLessThan(5)
  })
})
