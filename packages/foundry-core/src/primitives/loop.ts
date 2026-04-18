// `loop(id, { cond, body, max_iterations })` — runs body repeatedly until
// cond returns false or max_iterations reached. Returns the last body
// output. Emits `step_progress` with the iteration count on every pass.

import type { Context, Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { step_id } from '../brands.ts'
import type { Schema } from '../schema/schema.ts'
import { composite_child_failed } from '../errors.ts'
import { run } from '../engine/run.ts'

/**
 * Options for {@link loop}. `max_iterations` is a hard cap; exceeding it
 * produces a typed error rather than running forever.
 *
 * @example
 * const options: LoopOptions<string> = {
 *   cond: async (text) => text.length < 200,
 *   body: step('pad', async (s) => `${s} and more`),
 *   max_iterations: 10,
 * }
 */
export type LoopOptions<I> = {
  readonly cond: (input: I, iteration: number, ctx: Context) => boolean | Promise<boolean>
  readonly body: Step<I, I>
  readonly max_iterations: number
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<I>
}

/**
 * Run `body` repeatedly, threading its output back as the next input, until
 * `cond` returns false or `max_iterations` is reached. If the max is hit
 * while `cond` is still truthy, the loop returns a `CompositeChildFailed`
 * wrapping a `schema_violation` that names the exhausted iteration count.
 *
 * @example
 * const refine = loop<string>('refine', {
 *   cond: async (text) => text.length < 200,
 *   body: step('pad', async (s) => `${s} and more`),
 *   max_iterations: 10,
 * })
 */
export const loop = <I = unknown>(id: string, options: LoopOptions<I>): Step<I, I> => {
  const body = options.body
  const input_schema = (options.input_schema ?? body.input_schema) as Schema<I>
  const output_schema = (options.output_schema ?? body.output_schema) as Schema<I>
  const self: Step<I, I> = {
    id: step_id(id),
    kind: 'composite',
    input_schema,
    output_schema,
    describe: (): StepDescriptor => ({
      id,
      kind: 'composite',
      input_schema: input_schema.to_json_schema(),
      output_schema: output_schema.to_json_schema(),
      config: { primitive: 'loop', max_iterations: options.max_iterations },
      children: [body.describe()],
    }),
    run: async (input, ctx): Promise<Result<I>> => {
      let current = input
      let iteration = 0
      while (await options.cond(current, iteration, ctx)) {
        if (iteration >= options.max_iterations) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: body.id,
              cause: {
                kind: 'schema_violation',
                step_id: id,
                phase: 'run',
                schema_name: 'loop.max_iterations',
                issues: [
                  {
                    path: [],
                    message: `loop exhausted after ${options.max_iterations} iterations`,
                  },
                ],
              },
            })
          )
        }
        ctx.emit({
          type: 'step_progress',
          step_id: id,
          ts: Date.now(),
          payload: { iteration },
        })
        const r = await run(body, current, ctx)
        if (!r.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: body.id,
              cause: r.error,
            })
          )
        }
        current = r.value
        iteration += 1
      }
      return ok(current)
    },
  }
  return self
}

