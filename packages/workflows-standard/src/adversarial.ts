// `adversarial(id, { worker, evaluator, max_retries })` — a worker paired
// with an evaluator. The evaluator inspects the worker's output; a `fail`
// verdict threads the critique back into the worker's next turn. On the
// happy path the worker's output passes through; on max_retries exhaustion
// the composite returns a typed error naming the evaluator.
//
// Semantically identical to foundry-core's `with_feedback`; the split
// exists so evaluator-style domain vocabulary ("adversarial review") can
// stand on its own in the workflows-standard surface. Under the hood we
// delegate, opting the descriptor/error into the `adversarial` primitive
// name via `with_feedback`'s `primitive_name` hook.

import type { Step } from 'foundry-core'
import type {
  FeedbackInput,
  Verdict,
  WithFeedbackOptions,
} from 'foundry-core'
import { with_feedback } from 'foundry-core'

/**
 * Verdict returned by an {@link adversarial} evaluator. `pass` ends the
 * loop with the worker's output; `fail` threads its `feedback` into the
 * worker's next invocation.
 *
 * @example
 * const v: AdversarialVerdict = { verdict: 'fail', feedback: 'too terse' }
 */
export type AdversarialVerdict = Verdict

/**
 * Input shape the worker sees. `feedback` is `null` on the first turn and
 * carries the evaluator's critique on every retry.
 *
 * @example
 * const wi: AdversarialWorkerInput<string> = { input: 'draft', feedback: null }
 */
export type AdversarialWorkerInput<I> = FeedbackInput<I>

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
export type AdversarialOptions<I, O> = Omit<WithFeedbackOptions<I, O>, 'primitive_name'>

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
): Step<I, O> => with_feedback<I, O>(id, { ...options, primitive_name: 'adversarial' })
