// Fixture parity test. Drives the Claude Code harness against a stubbed
// subprocess that replays the `claude --print` output captured under
// `src/fixtures/` and asserts the emitted ProviderEvent sequence matches
// the canonical `BASIC_ECHO_FIXTURE` published by harness-mock.
//
// Reading this test is the cheapest way to see the contract in action:
// one fixture, one InvokeRequest, one ordered stream of events — emitted
// identically by both harnesses.

import { describe, expect, test } from 'vitest'
import type { EngineEvent, ProviderEvent } from 'foundry-core'
import { make_context } from 'foundry-core'
import { BASIC_ECHO_FIXTURE, FIXTURES } from 'harness-mock'

import { make_claude_code_harness } from '.././harness.ts'
import { make_fake_spawn, read_fixture_chunks } from '.././test-helpers.ts'

describe('fixture parity with harness-mock', () => {
  test('FIXTURES contains the basic_echo fixture used by this suite', () => {
    expect(FIXTURES.some((f) => f.name === BASIC_ECHO_FIXTURE.name)).toBe(true)
  })

  test('claude-code harness emits the BASIC_ECHO_FIXTURE event sequence', async () => {
    const chunks = read_fixture_chunks('basic-echo')
    const fake = make_fake_spawn({
      stdout_chunks: chunks,
      exit: { code: 0, signal: null },
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })

    const observed: ProviderEvent[] = []
    const ctx = make_context({
      emit: (event: EngineEvent) => {
        if (event.type === 'provider') observed.push(event.event)
      },
    })

    const result = await harness.execute(
      {
        agent_id: 'parity',
        model: BASIC_ECHO_FIXTURE.request.model,
        system: BASIC_ECHO_FIXTURE.request.system ?? '',
        input: BASIC_ECHO_FIXTURE.request.input,
      },
      ctx
    )

    expect(result.ok).toBe(true)
    expect(observed.map((e) => e.type)).toEqual(
      BASIC_ECHO_FIXTURE.events.map((e) => e.type)
    )
  })

  test('text deltas from the fixture reproduce the final output exactly', async () => {
    const chunks = read_fixture_chunks('basic-echo')
    const fake = make_fake_spawn({
      stdout_chunks: chunks,
      exit: { code: 0, signal: null },
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })

    const observed: ProviderEvent[] = []
    const ctx = make_context({
      emit: (event: EngineEvent) => {
        if (event.type === 'provider') observed.push(event.event)
      },
    })

    const result = await harness.execute(
      {
        agent_id: 'parity',
        model: BASIC_ECHO_FIXTURE.request.model,
        system: BASIC_ECHO_FIXTURE.request.system ?? '',
        input: BASIC_ECHO_FIXTURE.request.input,
      },
      ctx
    )

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.output).toBe(BASIC_ECHO_FIXTURE.output)

    const text_parts = observed
      .filter((e): e is Extract<ProviderEvent, { type: 'content_block_delta' }> =>
        e.type === 'content_block_delta'
      )
      .map((e) => e.text)
    expect(text_parts.join('')).toBe(BASIC_ECHO_FIXTURE.output)
  })
})
