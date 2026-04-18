// `map(id, { over, body })` — runs `body` once per element of `over(input)`,
// concurrently via Promise.allSettled; preserves index alignment on failure.

import type { Context, Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { ok } from '../result.ts'
import { step_id } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'
import { run } from '../engine/run.ts'

/**
 * Options for {@link map}. `over` produces the array to iterate; `body`
 * runs once per element. Schemas default to permissive `any_schema`.
 *
 * @example
 * const options: MapOptions<string[], string, string> = {
 *   over: (xs) => xs,
 *   body: step('up', async (s: string) => s.toUpperCase()),
 * }
 */
export type MapOptions<I, A, O> = {
  readonly over: (input: I, ctx: Context) => readonly A[] | Promise<readonly A[]>
  readonly body: Step<A, O>
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<readonly Result<O>[]>
}

/**
 * Run `body` once per element of `over(input)`. Returns a Result whose
 * value is the index-aligned array of child Results. Preserves partial
 * output on failure — the successful indices carry `ok: true` values,
 * failed indices carry the typed error.
 *
 * @example
 * const shout = map<string[], string, string>('shout', {
 *   over: (xs) => xs,
 *   body: step('up', async (s: string) => s.toUpperCase()),
 * })
 */
export const map = <I = unknown, A = unknown, O = unknown>(
  id: string,
  options: MapOptions<I, A, O>
): Step<I, readonly Result<O>[]> => {
  const input_schema = (options.input_schema ?? any_schema<I>(`${id}.in`)) as Schema<I>
  const output_schema = (options.output_schema ??
    any_schema<readonly Result<O>[]>(`${id}.out`)) as Schema<readonly Result<O>[]>
  const body = options.body
  const self: Step<I, readonly Result<O>[]> = {
    id: step_id(id),
    kind: 'composite',
    input_schema,
    output_schema,
    describe: (): StepDescriptor => ({
      id,
      kind: 'composite',
      input_schema: input_schema.to_json_schema(),
      output_schema: output_schema.to_json_schema(),
      config: { primitive: 'map' },
      children: [body.describe()],
    }),
    run: async (input, ctx): Promise<Result<readonly Result<O>[]>> => {
      const items = await options.over(input, ctx)
      const settled = await Promise.allSettled(items.map((item) => run(body, item, ctx)))
      const out: Result<O>[] = settled.map((s, i) => {
        if (s.status === 'fulfilled') return s.value
        return {
          ok: false,
          error: {
            kind: 'provider_error',
            step_id: `${body.id}.${i}`,
            phase: 'run',
            provider: 'engine',
            cause: s.reason,
            message: s.reason instanceof Error ? s.reason.message : String(s.reason),
          },
        }
      })
      return ok(out)
    },
  }
  return self
}
