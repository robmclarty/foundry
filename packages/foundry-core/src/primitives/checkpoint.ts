// `checkpoint(id)` — creates a git tag at run time via `ctx.git.tag(id)`.
// Returns the input unchanged. If the working tree is dirty in a way that
// would prevent rollback, the tag is refused; the failure surfaces as a
// typed `provider_error` with `provider: 'git'`.

import type { Context, Step } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { type Schema } from '../schema/schema.ts'
import { make_identity_script } from './_identity_script.ts'

/**
 * Create a Step that writes a git tag when it runs. Alpha's git interface
 * is minimal (tag, is_clean, head, reset_hard); a dirty working tree is
 * reported via the tag call and surfaced as a typed error.
 *
 * @example
 * const tag = checkpoint<MyState>('after_plan')
 * const r = await run(tag, state, ctx)
 * if (!r.ok && r.error.kind === 'provider_error') {
 *   // working tree was dirty
 * }
 */
export const checkpoint = <T = unknown>(
  id: string,
  schema?: Schema<T>
): Step<T, T> => {
  const side_effect = async (_input: T, ctx: Context): Promise<Result<void>> => {
    const r = await ctx.git.tag(id, `foundry checkpoint ${id}`)
    if (!r.ok) return err(r.error)
    return ok(undefined)
  }
  return make_identity_script<T>(
    schema
      ? { id, primitive: 'checkpoint', schema, side_effect }
      : { id, primitive: 'checkpoint', side_effect }
  )
}
