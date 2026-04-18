// ensemble(): fans specialists out in parallel, then runs a synthesizer
// over the collected proposals. Tests cover both synthesis modes, the
// empty-fan-out guard, and the describe/hydrate round-trip.

import { describe, expect, test } from 'vitest'
import {
  agent,
  harness_name,
  make_context,
  run,
  step,
  default_hydration_registry,
  hydrate,
  normalize_descriptor,
  ok,
  err,
  schema_violation,
  type Step,
} from 'foundry-core'
import { make_mock_harness } from 'harness-mock'
import { ensemble, type EnsembleProposals } from '.././ensemble.ts'

const MOCK = harness_name('mock')

// The mock harness echoes input uniformly; the `_label` arg documents the
// caller's intent (optimist/pessimist/etc.) at the call site without feeding
// into the agent's behaviour, which is driven by the canned response map.
const build_specialist = (
  id: string,
  _label: string
): Step<string, string> =>
  agent<string, string>({
    id,
    harness: MOCK,
    model: 'mock-small',
    system: `You are specialist ${id}.`,
  }) as Step<string, string>

const build_mock = () =>
  make_mock_harness({
    name: 'mock',
    responses: [
      // Specialist responses vary by system prompt via predicate match.
      { match: () => true, output: (input: unknown) => `echo:${String(input)}` },
    ],
  })

describe('ensemble()', () => {
  test('free-form mode: joins proposals and hands them to the synthesizer', async () => {
    const specialists = [
      build_specialist('optimist', 'up'),
      build_specialist('pessimist', 'down'),
    ]
    const synthesizer = step<string, string>(
      'merge',
      async (joined: string) => `VERDICT:\n${joined}`
    )
    const jury = ensemble<string, string, string>('jury', {
      specialists,
      mode: 'free_form',
      synthesizer,
    })
    const ctx = make_context({ harnesses: [build_mock()] })
    const r = await run(jury, 'question', ctx)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toContain('### optimist')
      expect(r.value).toContain('### pessimist')
      expect(r.value.startsWith('VERDICT:')).toBe(true)
    }
  })

  test('structured mode: synthesizer sees validated proposals record', async () => {
    const specialists = [
      build_specialist('a', ''),
      build_specialist('b', ''),
    ]
    const seen_ref: { value: EnsembleProposals<string> | null } = { value: null }
    const synthesizer = step<EnsembleProposals<string>, string>(
      'merge',
      async (bundle) => {
        seen_ref.value = bundle
        const joined = Object.entries(bundle.proposals)
          .map(([k, v]) => `${k}=${v}`)
          .join(',')
        return `SUMMARY(${joined})`
      }
    )
    const jury = ensemble<string, string, string>('jury', {
      specialists,
      mode: 'structured',
      synthesizer,
      validate_proposal: (v) =>
        typeof v === 'string'
          ? ok(v)
          : err(
              schema_violation({
                step_id: 'jury',
                phase: 'run',
                schema_name: 'proposal',
                issues: [{ path: [], message: 'expected string' }],
              })
            ),
    })
    const ctx = make_context({ harnesses: [build_mock()] })
    const r = await run(jury, 'input', ctx)

    expect(r.ok).toBe(true)
    expect(seen_ref.value).not.toBeNull()
    if (seen_ref.value) {
      expect(Object.keys(seen_ref.value.proposals).toSorted()).toEqual(['a', 'b'])
      expect(Object.keys(seen_ref.value.failures)).toHaveLength(0)
    }
  })

  test('structured mode: validator failures move proposals to failures', async () => {
    // Use two plain steps so each specialist produces a different value and
    // the validator can reject one deterministically.
    const specialists: readonly Step<string, string>[] = [
      step<string, string>('good', async () => 'clean-output'),
      step<string, string>('bad', async () => 'dirty-output'),
    ]
    const synthesizer = step<EnsembleProposals<string>, string>(
      'merge',
      async (bundle) =>
        `seen:${Object.keys(bundle.proposals).toSorted().join(',')};failures:${Object.keys(bundle.failures).toSorted().join(',')}`
    )
    const jury = ensemble<string, string, string>('jury', {
      specialists,
      mode: 'structured',
      synthesizer,
      validate_proposal: (v) =>
        typeof v === 'string' && !v.startsWith('dirty')
          ? ok(v)
          : err(
              schema_violation({
                step_id: 'jury',
                phase: 'run',
                schema_name: 'proposal',
                issues: [{ path: [], message: 'rejected' }],
              })
            ),
    })
    const ctx = make_context()
    const r = await run(jury, 'prompt', ctx)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value).toBe('seen:good;failures:bad')
    }
  })

  test('errors out when every specialist fails (empty fan-out)', async () => {
    const specialists = [build_specialist('a', '')]
    const synthesizer = step<EnsembleProposals<string>, string>(
      'merge',
      async () => 'should not run'
    )
    const jury = ensemble<string, string, string>('jury', {
      specialists,
      mode: 'structured',
      synthesizer,
    })
    // Mock that returns no match so every specialist fails.
    const mock = make_mock_harness({
      name: 'mock',
      responses: [],
    })
    const ctx = make_context({ harnesses: [mock] })
    const r = await run(jury, 'input', ctx)
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'composite_child_failed') {
      expect(r.error.cause.kind).toBe('schema_violation')
      if (r.error.cause.kind === 'schema_violation') {
        expect(r.error.cause.schema_name).toBe('ensemble.proposals')
      }
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const synthesizer = step<string, string>('merge', async (s) => s)
    const jury = ensemble<string, string, string>('rt_jury', {
      specialists: [
        step<string, string>('a', async (s) => s),
        step<string, string>('b', async (s) => s),
      ],
      mode: 'free_form',
      synthesizer,
    })

    const registry = default_hydration_registry({
      factories: {
        ensemble: (_desc) =>
          ok(ensemble<string, string, string>('rt_jury', {
            specialists: [
              step<string, string>('a', async (s) => s),
              step<string, string>('b', async (s) => s),
            ],
            mode: 'free_form',
            synthesizer: step<string, string>('merge', async (s) => s),
          })),
      },
      script_impls: {
        a: async (s) => s,
        b: async (s) => s,
        merge: async (s) => s,
      },
    })

    const h = hydrate(jury.describe(), registry)
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(jury.describe())
      )
    }
  })
})
