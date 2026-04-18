// Shared scaffold for identity-shaped `script` primitives (`passthrough`,
// `checkpoint`). Both emit input unchanged; they differ only in an optional
// side effect and the `config.primitive` tag in the descriptor. The helper
// is internal (no `_identity_script` export from the package barrel).

import type { Context, Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { step_id } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'

/**
 * Build a `script`-kind Step that returns its input unchanged. Optional
 * `side_effect` runs before the passthrough; a failing side effect maps
 * to an `err` of the same error. Used to factor the shared envelope out
 * of `passthrough` and `checkpoint`.
 *
 * @example
 * const noop = make_identity_script<number>({ id: 'noop', primitive: 'passthrough' })
 * const tag = make_identity_script<unknown>({
 *   id: 'after_plan',
 *   primitive: 'checkpoint',
 *   side_effect: async (_input, ctx) => ctx.git.tag('after_plan', 'foundry'),
 * })
 */
export const make_identity_script = <T>(args: {
  readonly id: string
  readonly primitive: string
  readonly schema?: Schema<T>
  readonly side_effect?: (input: T, ctx: Context) => Promise<Result<void>>
}): Step<T, T> => {
  const s = args.schema ?? (any_schema<T>(`${args.id}.value`) as Schema<T>)
  return {
    id: step_id(args.id),
    kind: 'script',
    input_schema: s,
    output_schema: s,
    describe: (): StepDescriptor => ({
      id: args.id,
      kind: 'script',
      input_schema: s.to_json_schema(),
      output_schema: s.to_json_schema(),
      config: { primitive: args.primitive },
    }),
    run: async (input, ctx): Promise<Result<T>> => {
      if (args.side_effect) {
        const r = await args.side_effect(input, ctx)
        if (!r.ok) return err(r.error)
      }
      return ok(input)
    },
  }
}
