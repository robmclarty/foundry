// `refine_loop(id, { initial, refiner, converged, max_iterations })` — given
// an initial step that produces the first draft and a refiner that receives
// the prior draft, iterate until `converged(draft)` returns true or
// `max_iterations` is reached. Each iteration sees the prior output as input.

import type { Step, StepDescriptor, Context } from 'foundry-core'
import type { Result } from 'foundry-core'
import {
  composite_child_failed,
  err,
  ok,
  run,
  schema_violation,
  step_id,
  type Schema,
} from 'foundry-core'

/**
 * Options accepted by {@link refine_loop}. `initial` produces the first
 * draft; `refiner` takes the current draft and produces the next; the
 * cycle terminates when `converged(draft)` returns true or
 * `max_iterations` is reached.
 *
 * @example
 * const options: RefineLoopOptions<string, string> = {
 *   initial: draft_agent,
 *   refiner: polish_agent,
 *   converged: (draft) => draft.length > 400,
 *   max_iterations: 5,
 * }
 */
export type RefineLoopOptions<I, O> = {
  readonly initial: Step<I, O>
  readonly refiner: Step<O, O>
  readonly converged: (draft: O, iteration: number, ctx: Context) => boolean | Promise<boolean>
  readonly max_iterations: number
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
}

/**
 * Iterate a draft to convergence. The initial step runs once; the refiner
 * then runs at most `max_iterations` times, each iteration receiving the
 * prior output. Hitting the iteration cap without converging produces a
 * typed `composite_child_failed` wrapping a `schema_violation`.
 *
 * @example
 * const polish = refine_loop<string, string>('polish', {
 *   initial: draft_agent,
 *   refiner: polish_agent,
 *   converged: (draft) => draft.includes('CONCLUSION'),
 *   max_iterations: 5,
 * })
 */
export const refine_loop = <I = unknown, O = unknown>(
  id: string,
  options: RefineLoopOptions<I, O>
): Step<I, O> => {
  const input_schema = (options.input_schema ?? options.initial.input_schema) as Schema<I>
  const output_schema = (options.output_schema ?? options.initial.output_schema) as Schema<O>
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
      config: { primitive: 'refine_loop', max_iterations: options.max_iterations },
      children: [options.initial.describe(), options.refiner.describe()],
    }),
    run: async (input, ctx): Promise<Result<O>> => {
      const initial_r = await run(options.initial, input, ctx)
      if (!initial_r.ok) {
        return err(
          composite_child_failed({
            step_id: id,
            phase: 'run',
            child_id: options.initial.id,
            cause: initial_r.error,
          })
        )
      }
      let draft = initial_r.value
      let iteration = 0
      for (;;) {
        if (await options.converged(draft, iteration, ctx)) {
          ctx.emit({
            type: 'step_progress',
            step_id: id,
            ts: Date.now(),
            payload: { iteration, converged: true },
          })
          return ok(draft)
        }
        if (iteration >= options.max_iterations) {
          ctx.emit({
            type: 'step_progress',
            step_id: id,
            ts: Date.now(),
            payload: { iteration, converged: false },
          })
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.refiner.id,
              cause: schema_violation({
                step_id: id,
                phase: 'run',
                schema_name: 'refine_loop.max_iterations',
                issues: [
                  {
                    path: ['max_iterations'],
                    message: `refine_loop exhausted after ${options.max_iterations} iterations without converging`,
                  },
                ],
              }),
            })
          )
        }
        ctx.emit({
          type: 'step_progress',
          step_id: id,
          ts: Date.now(),
          payload: { iteration },
        })
        const refined = await run(options.refiner, draft, ctx)
        if (!refined.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.refiner.id,
              cause: refined.error,
            })
          )
        }
        draft = refined.value
        iteration += 1
      }
    },
  }
  return self
}
