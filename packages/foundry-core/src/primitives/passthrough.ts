// Identity step. Useful for scaffolding, for the engine-overhead benchmark,
// and as a filler node when a workflow shape needs a typed edge.

import type { Step, StepDescriptor } from '../types.ts'
import { ok } from '../result.ts'
import { step_id } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'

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
      config: { primitive: 'passthrough' },
    }),
    run: async (input) => ok(input),
  }
  return self
}
