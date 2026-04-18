// research_cycle(): iterative gap analysis + specialist fan-out +
// synthesizer. Tests cover accumulation across iterations, termination on
// 'no_gaps' (with a reason visible in emitted events), and termination at
// 'max_iterations' producing a typed error.

import { describe, expect, test } from 'vitest'
import {
  default_hydration_registry,
  hydrate,
  make_context,
  normalize_descriptor,
  ok,
  run,
  step,
  type EngineEvent,
  type Step,
} from 'foundry-core'
import {
  research_cycle,
  type Finding,
  type GapAnalysis,
  type GapAnalyzerInput,
  type SpecialistInput,
  type SynthesizerInput,
} from './research_cycle.ts'

describe('research_cycle()', () => {
  test('findings accumulate across iterations rather than being overwritten', async () => {
    // Gap analyzer returns 1 gap per iteration for the first two iterations,
    // then 0 gaps (terminates with `no_gaps`).
    const gap_analyzer = step<GapAnalyzerInput<string>, GapAnalysis>(
      'gap_analyzer',
      async ({ findings }) => {
        if (findings.length === 0) return { gaps: ['g0'] }
        if (findings.length === 1) return { gaps: ['g1'] }
        return { gaps: [] }
      }
    )
    const specialist = step<SpecialistInput<string>, string>(
      'specialist',
      async ({ gap }) => `body-for-${gap}`
    )
    let seen: readonly Finding[] = []
    const synthesizer = step<SynthesizerInput<string>, string>(
      'synthesizer',
      async ({ findings }) => {
        seen = findings
        return findings.map((f) => f.gap).join(',')
      }
    )
    const cycle = research_cycle<string, string>('cycle', {
      gap_analyzer,
      specialists: [specialist],
      synthesizer,
      max_iterations: 5,
    })
    const r = await run(cycle, 'question', make_context())
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('g0,g1')
    expect(seen.map((f) => f.gap)).toEqual(['g0', 'g1'])
    expect(seen[0]?.iteration).toBe(0)
    expect(seen[1]?.iteration).toBe(1)
  })

  test('termination on no_gaps: reason visible on emitted events, synthesizer sees it', async () => {
    const gap_analyzer = step<GapAnalyzerInput<string>, GapAnalysis>(
      'gap_analyzer',
      async () => ({ gaps: [] })
    )
    const specialist = step<SpecialistInput<string>, string>(
      'specialist',
      async () => 'never_runs'
    )
    const synthesizer = step<SynthesizerInput<string>, string>(
      'synthesizer',
      async ({ reason }) => reason
    )
    const cycle = research_cycle<string, string>('cycle', {
      gap_analyzer,
      specialists: [specialist],
      synthesizer,
      max_iterations: 3,
    })
    const events: EngineEvent[] = []
    const ctx = make_context({ emit: (e) => events.push(e) })
    const r = await run(cycle, 'q', ctx)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('no_gaps')
    const progress = events.filter((e) => e.type === 'step_progress')
    const terminations = progress
      .map((e) =>
        (e as Extract<EngineEvent, { type: 'step_progress' }>).payload['termination']
      )
      .filter((v) => v !== undefined)
    expect(terminations).toContain('no_gaps')
  })

  test('termination at max_iterations produces a typed error', async () => {
    const gap_analyzer = step<GapAnalyzerInput<string>, GapAnalysis>(
      'gap_analyzer',
      async () => ({ gaps: ['never_closes'] })
    )
    const specialist = step<SpecialistInput<string>, string>(
      'specialist',
      async ({ gap }) => `body:${gap}`
    )
    const synthesizer = step<SynthesizerInput<string>, string>(
      'synthesizer',
      async () => 'unreachable'
    )
    const cycle = research_cycle<string, string>('cycle', {
      gap_analyzer,
      specialists: [specialist],
      synthesizer,
      max_iterations: 2,
    })
    const r = await run(cycle, 'q', make_context())
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.cause.kind).toBe('schema_violation')
      if (r.error.cause.kind === 'schema_violation') {
        expect(r.error.cause.schema_name).toBe('research_cycle.max_iterations')
        expect(r.error.cause.issues[0]?.message).toContain('never_closes')
      }
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const cycle = research_cycle<string, string>('rt_cycle', {
      gap_analyzer: step<GapAnalyzerInput<string>, GapAnalysis>(
        'gap_analyzer',
        async () => ({ gaps: [] })
      ),
      specialists: [
        step<SpecialistInput<string>, string>('specialist', async () => ''),
      ],
      synthesizer: step<SynthesizerInput<string>, string>(
        'synthesizer',
        async () => 'done'
      ),
      max_iterations: 3,
    })
    const registry = default_hydration_registry({
      factories: {
        research_cycle: (_desc) =>
          ok(
            research_cycle<string, string>('rt_cycle', {
              gap_analyzer: step<GapAnalyzerInput<string>, GapAnalysis>(
                'gap_analyzer',
                async () => ({ gaps: [] })
              ),
              specialists: [
                step<SpecialistInput<string>, string>('specialist', async () => ''),
              ],
              synthesizer: step<SynthesizerInput<string>, string>(
                'synthesizer',
                async () => 'done'
              ),
              max_iterations: 3,
            }) as unknown as Step<unknown, unknown>
          ),
      },
      script_impls: {
        gap_analyzer: async () => ({ gaps: [] }),
        specialist: async () => '',
        synthesizer: async () => 'done',
      },
    })
    const h = hydrate(cycle.describe(), registry)
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(cycle.describe())
      )
    }
  })
})
