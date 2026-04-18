// `checkpoint(id)` — creates a git tag at run time via `ctx.git.tag(id)`.
// Returns the input unchanged. If the working tree is dirty in a way that
// would prevent rollback, the tag is refused; the failure surfaces as a
// typed `provider_error` with `provider: 'git'`.

import type { Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { step_id } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'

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
  const s = schema ?? (any_schema<T>(`${id}.value`) as Schema<T>)
  const self: Step<T, T> = {
    id: step_id(id),
    kind: 'script',
    input_schema: s,
    output_schema: s,
    describe: (): StepDescriptor => ({
      id,
      kind: 'script',
      input_schema: s.to_json_schema(),
      output_schema: s.to_json_schema(),
      config: { primitive: 'checkpoint' },
    }),
    run: async (input, ctx): Promise<Result<T>> => {
      const r = await ctx.git.tag(id, `foundry checkpoint ${id}`)
      if (!r.ok) return err(r.error)
      return ok(input)
    },
  }
  return self
}
