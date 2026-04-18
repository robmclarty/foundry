// `sequence(id, steps)` — threads the first step's output into the second's
// input, and so on. Short-circuits on the first failure; the failing child's
// id and the wrapped error are surfaced on `CompositeChildFailed`.

import type { Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err } from '../result.ts'
import { step_id } from '../brands.ts'
import type { Schema } from '../schema/schema.ts'
import { composite_child_failed } from '../errors.ts'
import { run } from '../engine/run.ts'

/**
 * Compose a sequence of Steps. The output type of each step must match the
 * input type of the next; the engine threads values through in order.
 *
 * @example
 * const pipeline = sequence<string, number>('pipeline', [
 *   step('upper', async (s: string) => s.toUpperCase()),
 *   step('length', async (s: string) => s.length),
 * ])
 */
export const sequence = <I = unknown, O = unknown>(
  id: string,
  children: readonly Step<unknown, unknown>[],
  options?: { readonly input_schema?: Schema<I>; readonly output_schema?: Schema<O> }
): Step<I, O> => {
  const first = children[0]
  const last = children[children.length - 1]
  if (first === undefined || last === undefined) {
    // Construction-time arg validation; factory cannot return Result because
    // its type is Step<I, O>.
    throw new Error(`sequence ${id}: needs at least one child`) // ast-grep-ignore: no-throw-in-step
  }
  // The composer promises Step<I, O> at its public boundary; internally the
  // children are Step<unknown, unknown> because they're arbitrary. The
  // engine re-validates input at every child boundary, so the narrowing is
  // caught at runtime if a caller lies about I/O.
  // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
  const input_schema = (options?.input_schema ?? first.input_schema) as Schema<I>
  // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
  const output_schema = (options?.output_schema ?? last.output_schema) as Schema<O>
  const self: Step<I, O> = {
    id: step_id(id),
    kind: 'composite',
    input_schema,
    output_schema,
    describe: (): StepDescriptor => ({
      id,
      kind: 'composite',
      input_schema: input_schema.to_json_schema(),
      output_schema: output_schema.to_json_schema(),
      config: { primitive: 'sequence' },
      children: children.map((c) => c.describe()),
    }),
    run: async (input, ctx): Promise<Result<O>> => {
      let current: unknown = input
      for (const child of children) {
        const r = await run(child, current, ctx)
        if (!r.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: child.id,
              cause: r.error,
            })
          )
        }
        current = r.value
      }
      return output_schema.parse(current)
    },
  }
  return self
}

