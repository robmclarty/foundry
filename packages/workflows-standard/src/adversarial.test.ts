// adversarial(): worker runs, evaluator judges; a 'fail' verdict threads
// feedback back into the worker. Happy path, retry path, and max-retries
// termination each have a dedicated test, plus a describe/hydrate round-trip.

import { describe, expect, test } from 'vitest'
import {
  default_hydration_registry,
  hydrate,
  make_context,
  normalize_descriptor,
  ok,
  run,
  step,
  type Step,
} from 'foundry-core'
import {
  adversarial,
  type AdversarialEvaluatorInput,
  type AdversarialVerdict,
  type AdversarialWorkerInput,
} from './adversarial.ts'

describe('adversarial()', () => {
  test('happy path: evaluator passes, worker output is returned', async () => {
    const worker = step<AdversarialWorkerInput<string>, string>(
      'worker',
      async ({ input }) => `drafted: ${input}`
    )
    const evaluator = step<AdversarialEvaluatorInput<string, string>, AdversarialVerdict>(
      'evaluator',
      async () => ({ verdict: 'pass' })
    )
    const pipeline = adversarial<string, string>('review', {
      worker,
      evaluator,
      max_retries: 3,
    })
    const r = await run(pipeline, 'the spec', make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('drafted: the spec')
  })

  test('retry path: worker sees evaluator feedback on the second turn', async () => {
    const seen: (string | null)[] = []
    const worker = step<AdversarialWorkerInput<string>, string>(
      'worker',
      async ({ input, feedback }) => {
        seen.push(feedback)
        return feedback ? `${input} (revised after: ${feedback})` : `${input} (draft)`
      }
    )
    const evaluator = step<AdversarialEvaluatorInput<string, string>, AdversarialVerdict>(
      'evaluator',
      async ({ output }) =>
        output.includes('revised') ? { verdict: 'pass' } : { verdict: 'fail', feedback: 'tighten the intro' }
    )
    const pipeline = adversarial<string, string>('review', {
      worker,
      evaluator,
      max_retries: 3,
    })
    const r = await run(pipeline, 'plan', make_context())
    expect(r.ok).toBe(true)
    expect(seen).toEqual([null, 'tighten the intro'])
    if (r.ok) expect(r.value).toBe('plan (revised after: tighten the intro)')
  })

  test('max-retries termination surfaces typed CompositeChildFailed', async () => {
    const worker = step<AdversarialWorkerInput<string>, string>(
      'worker',
      async ({ input }) => input
    )
    const evaluator = step<AdversarialEvaluatorInput<string, string>, AdversarialVerdict>(
      'evaluator',
      async () => ({ verdict: 'fail', feedback: 'never good enough' })
    )
    const pipeline = adversarial<string, string>('review', {
      worker,
      evaluator,
      max_retries: 2,
    })
    const r = await run(pipeline, 'forever_bad', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe(evaluator.id)
      expect(r.error.cause.kind).toBe('schema_violation')
      if (r.error.cause.kind === 'schema_violation') {
        expect(r.error.cause.schema_name).toBe('adversarial.max_retries')
        expect(r.error.cause.issues[0]?.message).toContain('never good enough')
      }
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const worker = step<AdversarialWorkerInput<string>, string>(
      'worker',
      async ({ input }) => input
    )
    const evaluator = step<AdversarialEvaluatorInput<string, string>, AdversarialVerdict>(
      'evaluator',
      async () => ({ verdict: 'pass' })
    )
    const pipeline = adversarial<string, string>('rt_review', {
      worker,
      evaluator,
      max_retries: 2,
    })
    const registry = default_hydration_registry({
      factories: {
        adversarial: (_desc) =>
          ok(
            adversarial<string, string>('rt_review', {
              worker: step<AdversarialWorkerInput<string>, string>(
                'worker',
                async ({ input }) => input
              ),
              evaluator: step<
                AdversarialEvaluatorInput<string, string>,
                AdversarialVerdict
              >('evaluator', async () => ({ verdict: 'pass' })),
              max_retries: 2,
            }) as unknown as Step<unknown, unknown>
          ),
      },
      script_impls: {
        worker: async (input) => (input as AdversarialWorkerInput<string>).input,
        evaluator: async () => ({ verdict: 'pass' }),
      },
    })
    const h = hydrate(pipeline.describe(), registry)
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(pipeline.describe())
      )
    }
  })
})
