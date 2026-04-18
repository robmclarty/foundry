// Fixture parity test. Runs the mock harness against each shared fixture
// and asserts the emitted ProviderEvent stream matches the fixture
// verbatim. Phase 2's harness-claude-code reuses this same fixture set to
// prove both harnesses emit the same shapes.

import { describe, expect, test } from 'vitest'
import type { EngineEvent, ProviderEvent } from 'foundry-core'
import { make_context } from 'foundry-core'
import { BASIC_ECHO_FIXTURE, FIXTURES, type ProviderEventFixture } from '.././fixtures.ts'
import { make_mock_harness } from '.././index.ts'

const observe_harness = async (fixture: ProviderEventFixture): Promise<ProviderEvent[]> => {
  const events: EngineEvent[] = []
  const ctx = make_context({ emit: (e) => events.push(e) })
  const { input } = fixture.request
  if (typeof input !== 'string') {
    throw new TypeError(`fixtures.test expects string inputs, got ${typeof input}`)
  }
  const harness = make_mock_harness({
    responses: [
      {
        match: input,
        output: fixture.output,
        events: fixture.events,
      },
    ],
  })
  const r = await harness.execute({ agent_id: 'f', ...fixture.request }, ctx)
  expect(r.ok).toBe(true)
  if (r.ok) expect(r.value.output).toBe(fixture.output)
  return events
    .filter((e) => e.type === 'provider')
    .map((e) => e.event)
}

describe('provider-event fixtures', () => {
  test('exposes at least one fixture for Phase 2 parity', () => {
    expect(FIXTURES.length).toBeGreaterThan(0)
    expect(FIXTURES).toContain(BASIC_ECHO_FIXTURE)
  })

  test.each(FIXTURES)(
    'mock harness emits exact event sequence for fixture "$name"',
    async (fixture) => {
      const observed = await observe_harness(fixture)

      expect(observed).toEqual(fixture.events)
    }
  )

  test('fixture event sequence preserves variant ordering', async () => {
    const observed = await observe_harness(BASIC_ECHO_FIXTURE)

    expect(observed.map((e) => e.type)).toEqual([
      'message_start',
      'content_block_delta',
      'content_block_delta',
      'content_block_delta',
      'message_stop',
      'usage',
    ])
  })
})
