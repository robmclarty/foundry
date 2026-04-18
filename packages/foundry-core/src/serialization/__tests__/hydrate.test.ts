// Round-trip invariant for every primitive: describe → hydrate → describe
// produces a deep-equal descriptor.

import { describe, expect, test } from 'vitest'
import { default_hydration_registry, hydrate } from '.././hydrate.ts'
import { normalize_descriptor } from '.././describe.ts'
import { step } from '../../primitives/step.ts'
import { agent } from '../../primitives/agent.ts'
import { sequence } from '../../primitives/sequence.ts'
import { parallel } from '../../primitives/parallel.ts'
import { branch } from '../../primitives/branch.ts'
import { loop } from '../../primitives/loop.ts'
import { map } from '../../primitives/map.ts'
import { with_feedback, type FeedbackInput, type Verdict } from '../../primitives/with_feedback.ts'
import { checkpoint } from '../../primitives/checkpoint.ts'
import { passthrough } from '../../primitives/passthrough.ts'
import { shadow_eval, type ShadowEvalVerdict } from '../../primitives/shadow_eval.ts'
import { harness_name } from '../../brands.ts'
import type { Step } from '../../types.ts'
import { ok } from '../../result.ts'
import { make_context } from '../../engine/context.ts'
import { run } from '../../engine/run.ts'
import { descriptor_to_yaml, yaml_to_descriptor } from '.././yaml.ts'

// Round-trip tests care about descriptor symmetry, not script bodies. The
// actual slot types (e.g. `FeedbackInput<I>`) are invariant while
// passthrough exposes `Step<T, T>`; the descriptor shapes are identical at
// runtime so widening is safe here. Casts are concentrated at these named
// boundaries rather than scattered through the test body.
// oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
const as_feedback_worker = (s: Step<unknown, unknown>): Step<FeedbackInput<unknown>, unknown> => s as unknown as Step<FeedbackInput<unknown>, unknown>
// oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
const as_feedback_evaluator = (s: Step<unknown, unknown>): Step<{ input: unknown; output: unknown }, Verdict> => s as unknown as Step<{ input: unknown; output: unknown }, Verdict>
// oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
const as_shadow_judge = (s: Step<unknown, unknown>): Step<unknown, ShadowEvalVerdict> => s as unknown as Step<unknown, ShadowEvalVerdict>

const registry = default_hydration_registry({
  script_impls: {
    the_script: async (x) => x,
  },
})

describe('round-trip invariant', () => {
  test.each([
    ['passthrough', () => passthrough('p')],
    ['checkpoint', () => checkpoint('c')],
    ['sequence', () => sequence('s', [passthrough('a'), passthrough('b')])],
    ['parallel', () => parallel('p', [passthrough('a'), passthrough('b')])],
    [
      'branch',
      () =>
        branch<unknown, unknown>(
          'b',
          [{ id: 'x', when: () => true, body: passthrough('body') }],
          passthrough('fallback')
        ),
    ],
    [
      'loop',
      () => loop('l', { cond: () => false, body: passthrough('body'), max_iterations: 3 }),
    ],
    ['map', () => map('m', { over: () => [], body: passthrough('body') })],
    [
      'with_feedback',
      () =>
        with_feedback('wf', {
          worker: as_feedback_worker(passthrough('worker')),
          evaluator: as_feedback_evaluator(passthrough('evaluator')),
          max_retries: 2,
        }),
    ],
    [
      'shadow_eval',
      () =>
        shadow_eval('sh', {
          main: passthrough('main'),
          judge: as_shadow_judge(passthrough('judge')),
        }),
    ],
    [
      'agent',
      () =>
        agent({
          id: 'agent',
          harness: harness_name('mock'),
          model: 'x',
          system: 's',
        }),
    ],
  ])('describe → hydrate → describe is deep-equal: %s', (_name, build) => {
    const s = build()
    const h = hydrate(s.describe(), registry)
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(s.describe())
      )
    }
  })
})

describe('nested-workflow round-trip', () => {
  test('sequence of parallels containing agents round-trips through YAML and runs', async () => {
    const wf = sequence('top', [
      parallel('fan', [
        agent({
          id: 'a1',
          harness: harness_name('mock'),
          model: 'x',
          system: 's',
        }),
        passthrough('noop'),
      ]),
      passthrough('tail'),
    ])
    const text = descriptor_to_yaml(wf.describe())
    const parsed = yaml_to_descriptor(text)
    const h = hydrate(parsed, registry)
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(wf.describe())
      )
      // And it runs against the mock harness.
      const ctx = make_context({
        harnesses: [
          {
            name: harness_name('mock'),
            capabilities: new Set(['tools', 'streaming']),
            execute: async () => ok({ output: 'agent-reply' }),
          },
        ],
      })
      const r = await run(h.value, 'seed', ctx)
      expect(r.ok).toBe(true)
    }
  })
})

test('the_script placeholder is reachable through script hydration', () => {
  const s = step('the_script', async (x) => x)
  const h = hydrate(s.describe(), registry)
  expect(h.ok).toBe(true)
})
