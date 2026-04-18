// `adversarial(id, { worker, evaluator, max_retries })` — a worker paired
// with an evaluator. The evaluator inspects the worker's output; a `fail`
// verdict threads the critique back into the worker's next turn. On the
// happy path the worker's output passes through; on max_retries exhaustion
// the composite returns a typed error naming the evaluator.

import type { Step, StepDescriptor } from 'foundry-core'
import type { Result } from 'foundry-core'
import {
  any_schema,
  composite_child_failed,
  err,
  ok,
  run,
  schema_violation,
  step_id,
  type Schema,
} from 'foundry-core'

/**
 * Verdict returned by an {@link adversarial} evaluator. `pass` ends the
 * loop with the worker's output; `fail` threads its `feedback` into the
 * worker's next invocation.
 *
 * @example
 * const v: AdversarialVerdict = { verdict: 'fail', feedback: 'too terse' }
 */
export type AdversarialVerdict =
  | { readonly verdict: 'pass' }
  | { readonly verdict: 'fail'; readonly feedback: string }

/**
 * Input shape the worker sees. `feedback` is `null` on the first turn and
 * carries the evaluator's critique on every retry.
 *
 * @example
 * const wi: AdversarialWorkerInput<string> = { input: 'draft', feedback: null }
 */
export type AdversarialWorkerInput<I> = {
  readonly input: I
  readonly feedback: string | null
}

/**
 * Input shape the evaluator sees. Carries both the original input and the
 * worker's latest output so the evaluator can judge alignment without
 * relying on hidden state.
 *
 * @example
 * const ei: AdversarialEvaluatorInput<string, string> = {
 *   input: 'draft please',
 *   output: 'here is the draft',
 * }
 */
export type AdversarialEvaluatorInput<I, O> = {
  readonly input: I
  readonly output: O
}

/**
 * Options accepted by {@link adversarial}. `max_retries` counts evaluator
 * failures; on the Nth failure the composite bails with a typed error.
 *
 * @example
 * const options: AdversarialOptions<string, string> = {
 *   worker: draft_agent,
 *   evaluator: critic_agent,
 *   max_retries: 3,
 * }
 */
export type AdversarialOptions<I, O> = {
  readonly worker: Step<AdversarialWorkerInput<I>, O>
  readonly evaluator: Step<AdversarialEvaluatorInput<I, O>, AdversarialVerdict>
  readonly max_retries: number
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
}

/**
 * Compose a worker-plus-evaluator loop. The worker produces an output; the
 * evaluator accepts or rejects it; rejections re-run the worker with the
 * evaluator's feedback appended. The loop terminates on accept, on
 * `max_retries`, or on an unrecoverable child failure.
 *
 * @example
 * const reviewed = adversarial<string, string>('reviewed_draft', {
 *   worker: draft_agent,
 *   evaluator: critic_agent,
 *   max_retries: 3,
 * })
 */
export const adversarial = <I = unknown, O = unknown>(
  id: string,
  options: AdversarialOptions<I, O>
): Step<I, O> => {
  const input_schema = (options.input_schema ?? any_schema<I>(`${id}.in`)) as Schema<I>
  const output_schema = (options.output_schema ?? options.worker.output_schema) as Schema<O>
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
      config: { primitive: 'adversarial', max_retries: options.max_retries },
      children: [options.worker.describe(), options.evaluator.describe()],
    }),
    run: async (input, ctx): Promise<Result<O>> => {
      let feedback: string | null = null
      let attempt = 0
      for (;;) {
        const worker_input: AdversarialWorkerInput<I> = { input, feedback }
        const worker_r = await run(options.worker, worker_input, ctx)
        if (!worker_r.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.worker.id,
              cause: worker_r.error,
            })
          )
        }
        const evaluator_input: AdversarialEvaluatorInput<I, O> = {
          input,
          output: worker_r.value,
        }
        const eval_r = await run(options.evaluator, evaluator_input, ctx)
        if (!eval_r.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.evaluator.id,
              cause: eval_r.error,
            })
          )
        }
        if (eval_r.value.verdict === 'pass') return ok(worker_r.value)
        feedback = eval_r.value.feedback
        attempt += 1
        if (attempt > options.max_retries) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.evaluator.id,
              cause: schema_violation({
                step_id: id,
                phase: 'run',
                schema_name: 'adversarial.max_retries',
                issues: [
                  {
                    path: ['max_retries'],
                    message: `evaluator still failing after ${options.max_retries} retries; last feedback: ${feedback ?? ''}`,
                  },
                ],
              }),
            })
          )
        }
      }
    },
  }
  return self
}
