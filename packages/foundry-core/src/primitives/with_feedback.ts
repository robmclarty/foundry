// `with_feedback(id, { worker, evaluator, max_retries })` — a generic
// worker→evaluator loop. Evaluator returns `{ verdict: 'pass' }` or
// `{ verdict: 'fail', feedback }`. On failure the feedback is appended to
// the worker's next input (or replaces it, depending on the shape).

import type { Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { step_id } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'
import { composite_child_failed } from '../errors.ts'
import { run } from '../engine/run.ts'

/**
 * Verdict returned by a {@link with_feedback} evaluator. The
 * tagged-union shape is deliberate: `feedback` is only allowed on
 * failure, so a passing verdict cannot accidentally carry stale
 * feedback forward.
 *
 * @example
 * const good: Verdict = { verdict: 'pass' }
 * const bad: Verdict = { verdict: 'fail', feedback: 'too terse' }
 */
export type Verdict = { readonly verdict: 'pass' } | { readonly verdict: 'fail'; readonly feedback: string }

/**
 * The input shape the worker sees. A worker receives the caller's input
 * alongside any feedback produced by the previous evaluator pass (null on
 * the first pass).
 *
 * @example
 * const wi: FeedbackInput<string> = {
 *   input: 'draft please',
 *   feedback: 'tighten the intro',
 * }
 */
export type FeedbackInput<I> = { readonly input: I; readonly feedback: string | null }

/**
 * Options for {@link with_feedback}.
 *
 * @example
 * const options: WithFeedbackOptions<string, string> = {
 *   worker: draft_agent,
 *   evaluator: critic_agent,
 *   max_retries: 3,
 * }
 */
export type WithFeedbackOptions<I, O> = {
  readonly worker: Step<FeedbackInput<I>, O>
  readonly evaluator: Step<{ readonly input: I; readonly output: O }, Verdict>
  readonly max_retries: number
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
  /**
   * Override the `config.primitive` tag in the descriptor and the
   * `schema_name` in the retry-exhausted error. Used by wrappers (e.g.
   * workflows-standard's `adversarial`) to present the same loop under a
   * domain-specific name.
   */
  readonly primitive_name?: string
}

/**
 * Run a worker, then an evaluator; on a fail verdict, re-run the worker
 * with the evaluator's feedback threaded into its next input. After
 * `max_retries` failures, the composite errors with a
 * `CompositeChildFailed` naming the evaluator as the gating child.
 *
 * @example
 * const pipeline = with_feedback('draft', {
 *   worker: draft_agent,
 *   evaluator: critic_agent,
 *   max_retries: 3,
 * })
 */
export const with_feedback = <I = unknown, O = unknown>(
  id: string,
  options: WithFeedbackOptions<I, O>
): Step<I, O> => {
  const input_schema = (options.input_schema ?? any_schema<I>(`${id}.in`)) as Schema<I>
  const output_schema = (options.output_schema ?? options.worker.output_schema) as Schema<O>
  const primitive_name = options.primitive_name ?? 'with_feedback'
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
      config: { primitive: primitive_name, max_retries: options.max_retries },
      children: [options.worker.describe(), options.evaluator.describe()],
    }),
    run: async (input, ctx): Promise<Result<O>> => {
      let feedback: string | null = null
      let attempt = 0
      for (;;) {
        const worker_input: FeedbackInput<I> = { input, feedback }
        const worker_result = await run(options.worker, worker_input, ctx)
        if (!worker_result.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.worker.id,
              cause: worker_result.error,
            })
          )
        }
        const eval_result = await run(options.evaluator, {
          input,
          output: worker_result.value,
        }, ctx)
        if (!eval_result.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.evaluator.id,
              cause: eval_result.error,
            })
          )
        }
        if (eval_result.value.verdict === 'pass') {
          return ok(worker_result.value)
        }
        feedback = eval_result.value.feedback
        attempt += 1
        if (attempt > options.max_retries) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.evaluator.id,
              cause: {
                kind: 'schema_violation',
                step_id: id,
                phase: 'run',
                schema_name: `${primitive_name}.max_retries`,
                issues: [
                  {
                    path: [],
                    message: `evaluator still failing after ${options.max_retries} retries; last feedback: ${feedback}`,
                  },
                ],
              },
            })
          )
        }
      }
    },
  }
  return self
}

