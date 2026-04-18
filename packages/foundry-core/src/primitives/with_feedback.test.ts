// with_feedback(): evaluator feedback is threaded into the worker's next
// input; max_retries overflow surfaces CompositeChildFailed on the evaluator.

import { describe, expect, test } from 'vitest'
import { with_feedback, type Verdict, type FeedbackInput } from './with_feedback.ts'
import { step } from './step.ts'
import { passthrough } from './passthrough.ts'
import { run } from '../engine/run.ts'
import { make_context } from '../engine/context.ts'
import { default_hydration_registry, hydrate } from '../serialization/hydrate.ts'
import { normalize_descriptor } from '../serialization/describe.ts'

describe('with_feedback()', () => {
  test('passes feedback into the worker on retry', async () => {
    const seen_feedback: (string | null)[] = []
    const worker = step<FeedbackInput<string>, string>('worker', async ({ input, feedback }) => {
      seen_feedback.push(feedback)
      return feedback ? `${input}-fixed` : input
    })

    const evaluator = step<
      { input: string; output: string },
      Verdict
    >('evaluator', async ({ output }) =>
      output.endsWith('-fixed') ? { verdict: 'pass' } : { verdict: 'fail', feedback: 'make it fix' }
    )

    const pipeline = with_feedback<string, string>('pipeline', {
      worker,
      evaluator,
      max_retries: 3,
    })

    const r = await run(pipeline, 'draft', make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('draft-fixed')
    expect(seen_feedback).toEqual([null, 'make it fix'])
  })

  test('max_retries exhaustion surfaces CompositeChildFailed', async () => {
    const worker = step<FeedbackInput<string>, string>('worker', async ({ input }) => input)
    const evaluator = step<
      { input: string; output: string },
      Verdict
    >('eval', async () => ({ verdict: 'fail', feedback: 'no' }))
    const pipeline = with_feedback<string, string>('pipeline', {
      worker,
      evaluator,
      max_retries: 2,
    })
    const r = await run(pipeline, 'x', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.cause.kind).toBe('schema_violation')
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const pipeline = with_feedback('rt', {
      worker: passthrough('worker') as unknown as Parameters<typeof with_feedback>[1]['worker'],
      evaluator: passthrough('evaluator') as unknown as Parameters<typeof with_feedback>[1]['evaluator'],
      max_retries: 2,
    })
    const h = hydrate(pipeline.describe(), default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(pipeline.describe())
      )
    }
  })
})
