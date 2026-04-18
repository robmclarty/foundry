// Round-trip invariant for every primitive: describe → hydrate → describe
// produces a deep-equal descriptor.

import { describe, expect, test } from 'vitest'
import { default_hydration_registry, hydrate } from './hydrate.ts'
import { normalize_descriptor } from './describe.ts'
import { step } from '../primitives/step.ts'
import { agent } from '../primitives/agent.ts'
import { sequence } from '../primitives/sequence.ts'
import { parallel } from '../primitives/parallel.ts'
import { branch } from '../primitives/branch.ts'
import { loop } from '../primitives/loop.ts'
import { map } from '../primitives/map.ts'
import { with_feedback } from '../primitives/with_feedback.ts'
import { checkpoint } from '../primitives/checkpoint.ts'
import { passthrough } from '../primitives/passthrough.ts'
import { shadow_eval, type ShadowEvalVerdict } from '../primitives/shadow_eval.ts'
import { harness_name } from '../brands.ts'
import type { Step } from '../types.ts'
import { ok } from '../result.ts'
import { make_context } from '../engine/context.ts'
import { run } from '../engine/run.ts'
import { descriptor_to_yaml, yaml_to_descriptor } from './yaml.ts'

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
          worker: passthrough('worker') as unknown as Parameters<typeof with_feedback>[1]['worker'],
          evaluator: passthrough('evaluator') as unknown as Parameters<typeof with_feedback>[1]['evaluator'],
          max_retries: 2,
        }),
    ],
    [
      'shadow_eval',
      () =>
        shadow_eval('sh', {
          main: passthrough('main'),
          judge: passthrough('judge') as unknown as Step<unknown, ShadowEvalVerdict>,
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
