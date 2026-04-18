// Exercises the example workflow end-to-end against the mock harness.
// Proves the acceptance path described in Phase 1: script → agent → script
// produces a deterministic output and streams engine events.

import { describe, expect, test } from 'vitest'
import { make_context, run, type EngineEvent } from 'foundry-core'
import { build_mock_harness, build_workflow } from 'example-single-agent'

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
