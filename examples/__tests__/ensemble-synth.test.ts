// Exercises the ensemble-synth example end-to-end against the mock harness.
// Covers: the synthesizer receives all three specialist outputs, the final
// recommendation counts the notes correctly, and the sigil snapshot is
// stable.

import { describe, expect, test } from 'vitest'
import { make_context, run, type EngineEvent } from 'foundry-core'
import { build_mock_harness, build_workflow, run_demo } from 'example-ensemble-synth'

describe('example-ensemble-synth', () => {
  test('runs end-to-end: synthesizer sees three proposals and emits a recommendation', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    const result = await run(workflow, 'Foundry is a compositional framework.', ctx)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toBe('RECOMMENDATION(3 notes): revise per panel.')
    }
  })

  test('emits step_start events for each specialist sequence', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    await run(workflow, 'ok', ctx)

    const starts = events.filter((e) => e.type === 'step_start').map((e) => e.step_id)
    expect(starts).toContain('review_panel')
    expect(starts).toContain('structure')
    expect(starts).toContain('clarity')
    expect(starts).toContain('tone')
    expect(starts).toContain('synthesizer')
  })

  test('CLI output carries design-brief sigils (success path)', async () => {
    // Expect two lines: running-sigil and success-sigil. Match both the
    // exact ANSI foreground code AND the glyph so a palette drift fails
    // the test. Assertions run against literal strings rather than regex
    // to keep oxlint's no-control-regex rule happy.
    const ESC = String.fromCharCode(0x1b)
    const START_SIGIL = `${ESC}[38;2;255;107;26m\u25CF${ESC}[0m `
    const DONE_SIGIL = `${ESC}[38;2;46;204;113m\u2713${ESC}[0m `
    const lines: string[] = []
    await run_demo(
      'draft',
      () => {
        /* swallow events */
      },
      (line) => lines.push(line)
    )
    expect(lines).toHaveLength(2)
    expect(
      lines[0]?.startsWith(`${START_SIGIL}review_panel:`)
    ).toBe(true)
    expect(
      lines[1]?.startsWith(`${DONE_SIGIL}review_panel complete:`)
    ).toBe(true)
  })
})
