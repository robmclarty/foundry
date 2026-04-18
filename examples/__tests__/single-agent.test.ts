// Exercises the example workflow end-to-end against the mock harness.
// Proves the acceptance path described in Phase 1: script → agent → script
// produces a deterministic output and streams engine events.

import { describe, expect, test } from 'vitest'
import { make_context, run, type EngineEvent } from 'foundry-core'
import { build_mock_harness, build_workflow, run_demo } from 'example-single-agent'

describe('example-single-agent', () => {
  test('runs end-to-end against the mock harness and returns a successful result', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    const result = await run(workflow, 'HELLO, Foundry!', ctx)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toBe(
        'SUMMARY: The user said: "hello, foundry!". (mock-summarized in one sentence.)'
      )
    }
  })

  test('emits step_start and step_end events for the composite and every leaf', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    await run(workflow, 'ok', ctx)

    const starts = events.filter((e) => e.type === 'step_start').map((e) => e.step_id)
    const ends = events.filter((e) => e.type === 'step_end').map((e) => e.step_id)

    expect(starts).toContain('single_agent_demo')
    expect(starts).toContain('normalize')
    expect(starts).toContain('summarize')
    expect(starts).toContain('stamp')
    expect(ends).toEqual(expect.arrayContaining(starts))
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
      'HELLO, Foundry!',
      () => {
        /* swallow events */
      },
      (line) => lines.push(line)
    )
    expect(lines).toHaveLength(2)
    expect(
      lines[0]?.startsWith(`${START_SIGIL}single_agent_demo:`)
    ).toBe(true)
    expect(
      lines[1]?.startsWith(`${DONE_SIGIL}single_agent_demo complete:`)
    ).toBe(true)
  })

  test('includes the canned provider event stream from the mock harness', async () => {
    const workflow = build_workflow()
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [build_mock_harness()],
      emit: (e) => events.push(e),
    })

    await run(workflow, 'hello', ctx)

    const provider_events = events.filter((e) => e.type === 'provider')
    expect(provider_events.length).toBeGreaterThan(0)
  })
})
