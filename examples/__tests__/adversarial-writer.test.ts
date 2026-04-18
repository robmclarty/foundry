// Exercises the adversarial-writer example end-to-end against the mock
// harness. Proves the judge fails the first draft, the worker re-runs with
// feedback, and the judge passes the second draft.

import { describe, expect, test } from 'vitest'
import { make_context, run, type EngineEvent } from 'foundry-core'
import { build_mock_harness, build_workflow, run_demo } from 'example-adversarial-writer'

describe('example-adversarial-writer', () => {
  test('runs end-to-end: first draft fails, revision passes', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    const result = await run(workflow, 'Foundry', ctx)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toBe(
        'Foundry composes agent workflows from a small primitive set.'
      )
    }
  })

  test('emits two worker starts and two evaluator starts (one retry round)', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    await run(workflow, 'Foundry', ctx)

    const starts = events.filter((e) => e.type === 'step_start')
    const worker_starts = starts.filter((e) => e.step_id === 'worker')
    const evaluator_starts = starts.filter((e) => e.step_id === 'evaluator')
    expect(worker_starts).toHaveLength(2)
    expect(evaluator_starts).toHaveLength(2)
  })

  test('CLI output carries design-brief sigils (success path)', async () => {
    // ANSI escape sequences are asserted as strings (not regex) so the
    // oxlint no-control-regex rule stays clean; the sigils themselves come
    // from the shared design-brief CLI module so a drift breaks this test.
    const ESC = String.fromCharCode(0x1b)
    const START_SIGIL = `${ESC}[38;2;255;107;26m\u25CF${ESC}[0m `
    const DONE_SIGIL = `${ESC}[38;2;46;204;113m\u2713${ESC}[0m `
    const lines: string[] = []
    await run_demo(
      'Foundry',
      () => {
        /* swallow events */
      },
      (line) => lines.push(line)
    )
    expect(lines).toHaveLength(2)
    expect(
      lines[0]?.startsWith(`${START_SIGIL}reviewed_summary:`)
    ).toBe(true)
    expect(
      lines[1]?.startsWith(`${DONE_SIGIL}reviewed_summary complete:`)
    ).toBe(true)
  })
})
