// Exercises the research-cycle example end-to-end against the mock harness.
// Covers: the cycle terminates on the mock's staged `no_gaps` response,
// findings accumulate across iterations, all three specialists contribute,
// and the sigil snapshot is stable.

import { describe, expect, test } from 'vitest'
import { make_context, run, type EngineEvent } from 'foundry-core'
import { build_mock_harness, build_workflow, run_demo } from 'example-research-cycle'

describe('example-research-cycle', () => {
  test('runs end-to-end: cycle terminates and synthesizer emits a recommendation', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    const result = await run(workflow, 'Should we ship feature X?', ctx)

    expect(result.ok).toBe(true)
    if (result.ok) {
      // Mock reports three gaps on iteration 0 (one per specialist), then
      // `no_gaps` on iteration 1 — three findings, merged once.
      expect(result.value).toMatch(/RECOMMENDATION \(3 findings merged\)/)
    }
  })

  test('all three specialist roles fan out across the cycle', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    await run(workflow, 'ok', ctx)

    const starts = events.filter((e) => e.type === 'step_start').map((e) => e.step_id)
    expect(starts).toContain('investigate')
    expect(starts).toContain('gap_analyzer')
    expect(starts).toContain('market')
    expect(starts).toContain('technical')
    expect(starts).toContain('legal')
    expect(starts).toContain('synthesizer')
  })

  test('CLI output carries design-brief sigils (success path)', async () => {
    const ESC = String.fromCharCode(0x1b)
    const START_SIGIL = `${ESC}[38;2;255;107;26m\u25CF${ESC}[0m `
    const DONE_SIGIL = `${ESC}[38;2;46;204;113m\u2713${ESC}[0m `
    const lines: string[] = []
    await run_demo(
      'a question',
      () => {
        /* swallow events */
      },
      (line) => lines.push(line)
    )
    expect(lines).toHaveLength(2)
    expect(lines[0]?.startsWith(`${START_SIGIL}investigate:`)).toBe(true)
    expect(lines[1]?.startsWith(`${DONE_SIGIL}investigate complete:`)).toBe(true)
  })
})
