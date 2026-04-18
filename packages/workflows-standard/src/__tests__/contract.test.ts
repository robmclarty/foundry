// Extension of the Phase 1 contract test: round-trip each composite in
// workflows-standard through `describe → hydrate → describe` and assert the
// descriptors are deep-equal.

import { describe, expect, test } from 'vitest'
import {
  default_hydration_registry,
  hydrate,
  normalize_descriptor,
  ok,
  step,
  type Step,
} from 'foundry-core'
import {
  adversarial,
  ensemble,
  refine_loop,
  research_cycle,
  type AdversarialEvaluatorInput,
  type AdversarialVerdict,
  type AdversarialWorkerInput,
  type EnsembleProposals,
  type GapAnalysis,
  type GapAnalyzerInput,
  type SpecialistInput,
  type SynthesizerInput,
} from '../index.ts'

type CompositeCase = {
  readonly name: string
  readonly build: () => Step<unknown, unknown>
  readonly register: (
    base: ReturnType<typeof default_hydration_registry>
  ) => ReturnType<typeof default_hydration_registry>
}

const cases: readonly CompositeCase[] = [
  {
    name: 'ensemble (free-form)',
    build: () =>
      ensemble<string, string, string>('e_ff', {
        specialists: [
          step<string, string>('a', async (s) => s),
          step<string, string>('b', async (s) => s),
        ],
        mode: 'free_form',
        synthesizer: step<string, string>('merge', async (s) => s),
      }) as unknown as Step<unknown, unknown>,
    register: (base) => ({
      factories: {
        ...base.factories,
        ensemble: () =>
          ok(
            ensemble<string, string, string>('e_ff', {
              specialists: [
                step<string, string>('a', async (s) => s),
                step<string, string>('b', async (s) => s),
              ],
              mode: 'free_form',
              synthesizer: step<string, string>('merge', async (s) => s),
            }) as unknown as Step<unknown, unknown>
          ),
      },
      script_impls: {
        ...base.script_impls,
        a: async (s) => s,
        b: async (s) => s,
        merge: async (s) => s,
      },
    }),
  },
  {
    name: 'ensemble (structured)',
    build: () =>
      ensemble<string, string, string>('e_struct', {
        specialists: [step<string, string>('a', async (s) => s)],
        mode: 'structured',
        synthesizer: step<EnsembleProposals<string>, string>('merge', async () => 'ok'),
      }) as unknown as Step<unknown, unknown>,
    register: (base) => ({
      factories: {
        ...base.factories,
        ensemble: () =>
          ok(
            ensemble<string, string, string>('e_struct', {
              specialists: [step<string, string>('a', async (s) => s)],
              mode: 'structured',
              synthesizer: step<EnsembleProposals<string>, string>(
                'merge',
                async () => 'ok'
              ),
            }) as unknown as Step<unknown, unknown>
          ),
      },
      script_impls: {
        ...base.script_impls,
        a: async (s) => s,
        merge: async () => 'ok',
      },
    }),
  },
  {
    name: 'adversarial',
    build: () =>
      adversarial<string, string>('adv', {
        worker: step<AdversarialWorkerInput<string>, string>(
          'worker',
          async ({ input }) => input
        ),
        evaluator: step<AdversarialEvaluatorInput<string, string>, AdversarialVerdict>(
          'evaluator',
          async () => ({ verdict: 'pass' })
        ),
        max_retries: 2,
      }) as unknown as Step<unknown, unknown>,
    register: (base) => ({
      factories: {
        ...base.factories,
        adversarial: () =>
          ok(
            adversarial<string, string>('adv', {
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
        ...base.script_impls,
        worker: async () => '',
        evaluator: async () => ({ verdict: 'pass' }),
      },
    }),
  },
  {
    name: 'refine_loop',
    build: () =>
      refine_loop<string, string>('rf', {
        initial: step<string, string>('initial', async (s) => s),
        refiner: step<string, string>('refiner', async (s) => s),
        converged: () => true,
        max_iterations: 3,
      }) as unknown as Step<unknown, unknown>,
    register: (base) => ({
      factories: {
        ...base.factories,
        refine_loop: () =>
          ok(
            refine_loop<string, string>('rf', {
              initial: step<string, string>('initial', async (s) => s),
              refiner: step<string, string>('refiner', async (s) => s),
              converged: () => true,
              max_iterations: 3,
            }) as unknown as Step<unknown, unknown>
          ),
      },
      script_impls: {
        ...base.script_impls,
        initial: async (s) => s,
        refiner: async (s) => s,
      },
    }),
  },
  {
    name: 'research_cycle',
    build: () =>
      research_cycle<string, string>('rc', {
        gap_analyzer: step<GapAnalyzerInput<string>, GapAnalysis>(
          'gap_analyzer',
          async () => ({ gaps: [] })
        ),
        specialists: [
          step<SpecialistInput<string>, string>('specialist', async () => ''),
        ],
        synthesizer: step<SynthesizerInput<string>, string>(
          'synthesizer',
          async () => ''
        ),
        max_iterations: 2,
      }) as unknown as Step<unknown, unknown>,
    register: (base) => ({
      factories: {
        ...base.factories,
        research_cycle: () =>
          ok(
            research_cycle<string, string>('rc', {
              gap_analyzer: step<GapAnalyzerInput<string>, GapAnalysis>(
                'gap_analyzer',
                async () => ({ gaps: [] })
              ),
              specialists: [
                step<SpecialistInput<string>, string>('specialist', async () => ''),
              ],
              synthesizer: step<SynthesizerInput<string>, string>(
                'synthesizer',
                async () => ''
              ),
              max_iterations: 2,
            }) as unknown as Step<unknown, unknown>
          ),
      },
      script_impls: {
        ...base.script_impls,
        gap_analyzer: async () => ({ gaps: [] }),
        specialist: async () => '',
        synthesizer: async () => '',
      },
    }),
  },
]

describe('workflows-standard composite contract', () => {
  test.each(cases)('$name round-trips through describe → hydrate', (c) => {
    const built = c.build()
    const registry = c.register(default_hydration_registry())
    const hydrated = hydrate(built.describe(), registry)
    expect(hydrated.ok).toBe(true)
    if (hydrated.ok) {
      expect(normalize_descriptor(hydrated.value.describe())).toEqual(
        normalize_descriptor(built.describe())
      )
    }
  })
})
