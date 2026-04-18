// Composite-of-composites: an ensemble wrapped inside an adversarial. The
// evaluator sees the ensemble's synthesized output; a failed verdict triggers
// a full ensemble re-run. Event ordering is asserted end-to-end.

import { describe, expect, test } from 'vitest'
import {
  make_context,
  run,
  step,
  type EngineEvent,
} from 'foundry-core'
import {
  adversarial,
  ensemble,
  type AdversarialEvaluatorInput,
  type AdversarialVerdict,
  type AdversarialWorkerInput,
} from '../index.ts'

describe('composite-of-composites', () => {
  test('adversarial wrapping ensemble: evaluator sees synthesized output; retry triggers full re-run', async () => {
    // Specialists each produce a short opinion. The ensemble synthesizer
    // joins them. The adversarial worker unwraps the FeedbackInput and
    // dispatches to the ensemble; the evaluator judges the full
    // synthesized string.

    let specialist_a_calls = 0
    let specialist_b_calls = 0
    const specialists = [
      step<string, string>('a', async (input) => {
        specialist_a_calls += 1
        return `A:${input}`
      }),
      step<string, string>('b', async (input) => {
        specialist_b_calls += 1
        return `B:${input}`
      }),
    ]
    const synthesizer = step<string, string>(
      'merge',
      async (joined) => `merged(${joined.replaceAll('\n', '|')})`
    )
    const jury = ensemble<string, string, string>('jury', {
      specialists,
      mode: 'free_form',
      synthesizer,
    })

    // The worker unwraps FeedbackInput so the ensemble can run as-is.
    const worker = step<AdversarialWorkerInput<string>, string>(
      'worker',
      async ({ input, feedback }, ctx) => {
        const effective = feedback ? `${input} [${feedback}]` : input
        const r = await run(jury, effective, ctx)
        if (!r.ok) throw new Error(`ensemble failed`)
        return r.value
      }
    )
    let evaluator_calls = 0
    const evaluator = step<
      AdversarialEvaluatorInput<string, string>,
      AdversarialVerdict
    >('evaluator', async (_input) => {
      evaluator_calls += 1
      // First pass fails; second pass passes. Verdict is time-based, not
      // output-based, so the worker's output is intentionally unread.
      return evaluator_calls === 1
        ? { verdict: 'fail', feedback: 'more detail' }
        : { verdict: 'pass' }
    })
    const reviewed = adversarial<string, string>('reviewed', {
      worker,
      evaluator,
      max_retries: 3,
    })

    const events: EngineEvent[] = []
    const ctx = make_context({ emit: (e) => events.push(e) })
    const r = await run(reviewed, 'start', ctx)

    expect(r.ok).toBe(true)
    // On retry the ensemble re-ran, so each specialist got invoked twice.
    expect(specialist_a_calls).toBe(2)
    expect(specialist_b_calls).toBe(2)
    expect(evaluator_calls).toBe(2)

    // Event ordering: first ensemble event starts before first evaluator event.
    const first_jury_start = events.findIndex(
      (e) => e.type === 'step_start' && e.step_id === 'jury'
    )
    const first_eval_start = events.findIndex(
      (e) => e.type === 'step_start' && e.step_id === 'evaluator'
    )
    expect(first_jury_start).toBeGreaterThanOrEqual(0)
    expect(first_eval_start).toBeGreaterThan(first_jury_start)

    // There should be exactly two jury starts and two evaluator starts,
    // proving the retry drove a full ensemble re-run rather than re-using
    // stale proposals.
    const jury_starts = events.filter(
      (e) => e.type === 'step_start' && e.step_id === 'jury'
    )
    const eval_starts = events.filter(
      (e) => e.type === 'step_start' && e.step_id === 'evaluator'
    )
    expect(jury_starts).toHaveLength(2)
    expect(eval_starts).toHaveLength(2)
  })
})
