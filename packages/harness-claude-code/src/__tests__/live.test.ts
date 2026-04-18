// Opt-in integration test against the real Claude Code CLI. Skipped
// unless FOUNDRY_TEST_CLAUDE_LIVE=1 is set so the package's normal test
// run stays hermetic. Run with:
//
//   FOUNDRY_TEST_CLAUDE_LIVE=1 pnpm -F harness-claude-code test live
//
// Prerequisites:
//   - `claude` binary on PATH
//   - user has run `claude /login`
//
// The test spawns a single small turn against claude-haiku-4-5-20251001
// and asserts the harness produced a non-empty output and at least one
// provider event. It's deliberately coarse; exact text is model-dependent.

import { describe, expect, test } from 'vitest'
import type { EngineEvent, ProviderEvent } from 'foundry-core'
import { make_context } from 'foundry-core'

import { make_claude_code_harness } from '.././harness.ts'

const LIVE_ENABLED = process.env['FOUNDRY_TEST_CLAUDE_LIVE'] === '1'
const describe_live = LIVE_ENABLED ? describe : describe.skip

describe_live('live claude code CLI integration (FOUNDRY_TEST_CLAUDE_LIVE=1)', () => {
  test('runs a minimal turn against claude-haiku-4-5-20251001', async () => {
    const harness = make_claude_code_harness({
      startup_timeout_ms: 30_000,
      stall_timeout_ms: 60_000,
    })

    const events: ProviderEvent[] = []
    const ctx = make_context({
      emit: (event: EngineEvent) => {
        if (event.type === 'provider') events.push(event.event)
      },
    })

    const result = await harness.execute(
      {
        agent_id: 'live',
        model: 'claude-haiku-4-5-20251001',
        system: 'Respond with the single word: pong',
        input: 'ping',
      },
      ctx
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(typeof result.value.output).toBe('string')
      expect(String(result.value.output).length).toBeGreaterThan(0)
    }
    expect(events.length).toBeGreaterThan(0)
    expect(events.some((e) => e.type === 'message_start')).toBe(true)
    expect(events.some((e) => e.type === 'message_stop')).toBe(true)
  }, 60_000)
})
