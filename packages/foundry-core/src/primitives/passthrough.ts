// Identity step. Useful for scaffolding, for the engine-overhead benchmark,
// and as a filler node when a workflow shape needs a typed edge.

import type { Step } from '../types.ts'
import { type Schema } from '../schema/schema.ts'
import { make_identity_script } from './_identity_script.ts'

/**
 * Return a Step that emits its input unchanged.
 *
 * @example
 * const noop = passthrough<number>('noop')
 * const result = await run(noop, 42, ctx) // ok(42)
 */
export const passthrough = <T = unknown>(
  id: string,
  schema?: Schema<T>
): Step<T, T> =>
  make_identity_script<T>(schema ? { id, primitive: 'passthrough', schema } : { id, primitive: 'passthrough' })
