// Deterministic mock responses, keyed by the prompt-tag prefix prompts.ts
// emits. In mock mode the benchmark becomes a smoke test: every config
// returns a working fix for every fixture, which exercises the full
// orchestration (agent steps, ensemble fan-out, refine_loop convergence)
// without hitting the network. Real quality measurement requires
// `FOUNDRY_HARNESS=claude-code`.

import type { MockResponse } from 'harness-mock'
import type { FixtureName } from './fixtures.ts'

const CANNED_FIXES: Readonly<Record<FixtureName, string>> = {
  off_by_one: `export const last_n = (arr, n) => (n === 0 ? [] : arr.slice(-n))
`,
  wrong_comparison: `export const all_above = (arr, threshold) => arr.every((x) => x > threshold)
`,
  swapped_args: `export const safe_divide = (numerator, denominator) => numerator / denominator
`,
  missing_null_guard: `export const initial = (name) => {
  if (name === null || name === undefined || name === '') return '?'
  return name[0].toUpperCase()
}
`,
  reduce_accumulator: `export const sum_numeric = (arr) =>
  arr.reduce((acc, v) => acc + (typeof v === 'number' ? v : 0), 0)
`,
}

const matches_tag = (tag: string, name: FixtureName) =>
  (v: unknown): boolean => typeof v === 'string' && v.startsWith(`${tag}[${name}]`)

/**
 * Build mock responses that return the canned correct fix for every
 * (tag, fixture) combination used by the three configs. One response per
 * `(PROPOSE|REFINE|SYNTH, fixture)` pair — 15 total.
 *
 * @example
 * const h = make_mock_harness({ responses: build_mock_responses() })
 */
export const build_mock_responses = (): readonly MockResponse[] => {
  const out: MockResponse[] = []
  for (const [name, fix] of Object.entries(CANNED_FIXES)) {
    const fixture_name = name as FixtureName
    for (const tag of ['PROPOSE', 'REFINE', 'SYNTH'] as const) {
      out.push({
        match: matches_tag(tag, fixture_name),
        output: () => fix,
        events: [
          { type: 'message_stop', reason: 'end_turn' },
          { type: 'usage', tokens: 64 },
        ],
      })
    }
  }
  return out
}
