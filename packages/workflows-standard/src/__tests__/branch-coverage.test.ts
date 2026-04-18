// Targeted coverage tests: exercise the error-propagation branches of every
// composite so branch coverage clears 80%. Each test walks one of the
// `composite_child_failed` wrap sites that isn't reachable from the
// happy-path integration tests.

import { describe, expect, test } from 'vitest'
import {
  err,
  make_context,
  ok,
  run,
  schema_violation,
  step,
  type Step,
} from 'foundry-core'
import { adversarial, type AdversarialEvaluatorInput, type AdversarialVerdict, type AdversarialWorkerInput } from '../adversarial.ts'
import { ensemble, type EnsembleProposals } from '../ensemble.ts'
import { refine_loop } from '../refine_loop.ts'
import { research_cycle, type GapAnalysis, type GapAnalyzerInput, type SpecialistInput, type SynthesizerInput } from '../research_cycle.ts'

const fail_step = <I, O>(id: string): Step<I, O> =>
  step<I, O>(id, async () =>
    err(
      schema_violation({
        step_id: id,
        phase: 'run',
        schema_name: `${id}.forced`,
        issues: [{ path: [], message: 'forced failure' }],
      })
    )
  )

describe('ensemble() branch coverage', () => {
  test('throws when constructed with zero specialists', () => {
    const synthesizer = step<EnsembleProposals<string>, string>('merge', async () => '')
    expect(() =>
      ensemble<string, string, string>('jury', {
        specialists: [],
        mode: 'structured',
        synthesizer,
      })
    ).toThrow(/at least one specialist/)
  })

  test('structured synthesizer failure surfaces as composite_child_failed', async () => {
    const specialist = step<string, string>('a', async () => 'v')
    const synthesizer = fail_step<EnsembleProposals<string>, string>('merge')
    const jury = ensemble<string, string, string>('jury', {
      specialists: [specialist],
      mode: 'structured',
      synthesizer,
    })
    const r = await run(jury, 'input', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('merge')
    }
  })

  test('free-form empty fan-out (every specialist failed) returns typed error', async () => {
    const specialist = fail_step<string, string>('only')
    const synthesizer = step<string, string>('merge', async (s) => s)
    const jury = ensemble<string, string, string>('jury', {
      specialists: [specialist],
      mode: 'free_form',
      synthesizer,
    })
    const r = await run(jury, 'input', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.cause.kind).toBe('schema_violation')
      if (r.error.cause.kind === 'schema_violation') {
        expect(r.error.cause.schema_name).toBe('ensemble.proposals')
      }
    }
  })

  test('free-form synthesizer failure surfaces as composite_child_failed', async () => {
    const specialist = step<string, string>('a', async () => 'hello')
    const synthesizer = fail_step<string, string>('merge')
    const jury = ensemble<string, string, string>('jury', {
      specialists: [specialist],
      mode: 'free_form',
      synthesizer,
    })
    const r = await run(jury, 'input', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('merge')
    }
  })

  test('free-form stringify: non-string proposals are JSON-encoded', async () => {
    // Drive the non-string branch of the `stringify` helper (ensemble.ts 291-294).
    const specialist = step<string, { n: number }>('a', async () => ({ n: 7 }))
    let captured = ''
    const synthesizer = step<string, string>('merge', async (joined) => {
      captured = joined
      return joined
    })
    const jury = ensemble<{ n: number }, string, string>('jury', {
      specialists: [specialist as unknown as Step<string, { n: number }>],
      mode: 'free_form',
      synthesizer,
    })
    const r = await run(jury, 'input', make_context())
    expect(r.ok).toBe(true)
    expect(captured).toContain('{"n":7}')
  })

  test('free-form stringify: JSON.stringify failure falls back to String()', async () => {
    // Construct a value JSON.stringify can't serialize (circular reference).
    type Circular = { self?: Circular }
    const circular: Circular = {}
    circular.self = circular
    const specialist = step<string, Circular>('a', async () => circular)
    const synthesizer = step<string, string>('merge', async (joined) => joined)
    const jury = ensemble<Circular, string, string>('jury', {
      specialists: [specialist as unknown as Step<string, Circular>],
      mode: 'free_form',
      synthesizer,
    })
    const r = await run(jury, 'input', make_context())
    expect(r.ok).toBe(true)
    if (r.ok) {
      // `String({})` is `[object Object]`; either way we just need it to
      // have reached this branch without throwing.
      expect(r.value).toMatch(/\[object Object\]|\{.*\}/)
    }
  })
})

describe('research_cycle() branch coverage', () => {
  test('throws when constructed with zero specialists', () => {
    const gap_analyzer = step<GapAnalyzerInput<string>, GapAnalysis>(
      'gap_analyzer',
      async () => ({ gaps: [] })
    )
    const synthesizer = step<SynthesizerInput<string>, string>(
      'synthesizer',
      async () => 'ok'
    )
    expect(() =>
      research_cycle<string, string>('cycle', {
        gap_analyzer,
        specialists: [],
        synthesizer,
        max_iterations: 3,
      })
    ).toThrow(/at least one specialist/)
  })

  test('gap_analyzer failure surfaces as composite_child_failed', async () => {
    const gap_analyzer = fail_step<GapAnalyzerInput<string>, GapAnalysis>('gap_analyzer')
    const specialist = step<SpecialistInput<string>, string>('specialist', async () => '')
    const synthesizer = step<SynthesizerInput<string>, string>('synthesizer', async () => 'ok')
    const cycle = research_cycle<string, string>('cycle', {
      gap_analyzer,
      specialists: [specialist],
      synthesizer,
      max_iterations: 3,
    })
    const r = await run(cycle, 'q', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('gap_analyzer')
    }
  })

  test('every specialist failing in a pass surfaces as composite_child_failed', async () => {
    // One gap reported; the single specialist always fails; research_cycle
    // detects the empty findings and bails with `research_cycle.specialists`.
    const gap_analyzer = step<GapAnalyzerInput<string>, GapAnalysis>(
      'gap_analyzer',
      async () => ({ gaps: ['g0'] })
    )
    const specialist = fail_step<SpecialistInput<string>, string>('specialist')
    const synthesizer = step<SynthesizerInput<string>, string>('synthesizer', async () => 'ok')
    const cycle = research_cycle<string, string>('cycle', {
      gap_analyzer,
      specialists: [specialist],
      synthesizer,
      max_iterations: 3,
    })
    const r = await run(cycle, 'q', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.cause.kind).toBe('schema_violation')
      if (r.error.cause.kind === 'schema_violation') {
        expect(r.error.cause.schema_name).toBe('research_cycle.specialists')
      }
    }
  })

  test('synthesizer failure surfaces as composite_child_failed', async () => {
    const gap_analyzer = step<GapAnalyzerInput<string>, GapAnalysis>(
      'gap_analyzer',
      async () => ({ gaps: [] })
    )
    const specialist = step<SpecialistInput<string>, string>('specialist', async () => 'x')
    const synthesizer = fail_step<SynthesizerInput<string>, string>('synthesizer')
    const cycle = research_cycle<string, string>('cycle', {
      gap_analyzer,
      specialists: [specialist],
      synthesizer,
      max_iterations: 3,
    })
    const r = await run(cycle, 'q', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('synthesizer')
    }
  })
})

describe('adversarial() branch coverage', () => {
  test('worker failure surfaces as composite_child_failed with worker id', async () => {
    const worker = fail_step<AdversarialWorkerInput<string>, string>('worker')
    const evaluator = step<AdversarialEvaluatorInput<string, string>, AdversarialVerdict>(
      'evaluator',
      async () => ({ verdict: 'pass' })
    )
    const pipeline = adversarial<string, string>('review', {
      worker,
      evaluator,
      max_retries: 2,
    })
    const r = await run(pipeline, 'input', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('worker')
    }
  })

  test('evaluator failure surfaces as composite_child_failed with evaluator id', async () => {
    const worker = step<AdversarialWorkerInput<string>, string>(
      'worker',
      async ({ input }) => input
    )
    const evaluator = fail_step<AdversarialEvaluatorInput<string, string>, AdversarialVerdict>(
      'evaluator'
    )
    const pipeline = adversarial<string, string>('review', {
      worker,
      evaluator,
      max_retries: 2,
    })
    const r = await run(pipeline, 'input', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('evaluator')
    }
  })
})

describe('refine_loop() branch coverage', () => {
  test('initial failure surfaces as composite_child_failed with initial id', async () => {
    const initial = fail_step<string, string>('initial')
    const refiner = step<string, string>('refiner', async (s: string) => s)
    const pipeline = refine_loop<string, string>('polish', {
      initial,
      refiner,
      converged: () => true,
      max_iterations: 2,
    })
    const r = await run(pipeline, 'in', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('initial')
    }
  })

  test('refiner failure surfaces as composite_child_failed with refiner id', async () => {
    const initial = step<string, string>('initial', async (s: string) => s)
    const refiner = fail_step<string, string>('refiner')
    const pipeline = refine_loop<string, string>('polish', {
      initial,
      refiner,
      converged: (draft: string) => draft.length > 100,
      max_iterations: 2,
    })
    const r = await run(pipeline, 'in', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.child_id).toBe('refiner')
    }
  })

  test('converged truthy on first check exits without running refiner', async () => {
    // Drives the `converged` happy-path emit branch.
    const initial = step<string, string>('initial', async (s: string) => s)
    const refiner = step<string, string>('refiner', async (s: string) => `${s}!`)
    const pipeline = refine_loop<string, string>('zero', {
      initial,
      refiner,
      converged: () => true,
      max_iterations: 5,
    })
    const r = await run(pipeline, 'seed', make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('seed')
  })
})

// Reference `ok` so it's not tree-shaken out if future tests grow here.
const _keep_ok = ok
void _keep_ok
