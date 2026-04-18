// Harness conformance; canned responses; streaming order; capability set.
// Network silence is asserted in a dedicated test.

import { describe, expect, test } from 'vitest'
import type { Capability, EngineEvent, Harness } from 'foundry-core'
import { make_context } from 'foundry-core'
import { DEFAULT_MOCK_CAPABILITIES, make_mock_harness } from './index.ts'

describe('make_mock_harness', () => {
  test('returns a value whose shape matches the Harness contract', () => {
    const h: Harness = make_mock_harness({ responses: [] })
    expect(typeof h.name).toBe('string')
    expect(h.capabilities instanceof Set).toBe(true)
    expect(typeof h.execute).toBe('function')
  })

  test('declares the default capability set when none is provided', () => {
    const h = make_mock_harness({ responses: [] })
    expect([...h.capabilities]).toEqual([...DEFAULT_MOCK_CAPABILITIES])
  })

  test('accepts an override capability set', () => {
    const caps = new Set<Capability>(['streaming'])
    const h = make_mock_harness({ responses: [], capabilities: caps })
    expect([...h.capabilities]).toEqual(['streaming'])
  })

  test('returns canned output for an exact-string match', async () => {
    const h = make_mock_harness({
      responses: [{ match: 'hello', output: 'world' }],
    })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'hello' },
      ctx
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('world')
  })

  test('returns canned output for a regex match', async () => {
    const h = make_mock_harness({
      responses: [{ match: /^draft:/, output: 'ok' }],
    })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'draft: hi' },
      ctx
    )
    expect(r.ok).toBe(true)
  })

  test('returns canned output for a predicate match', async () => {
    const h = make_mock_harness({
      responses: [{ match: (v) => typeof v === 'number', output: 'number' }],
    })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 42 },
      ctx
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('number')
  })

  test('errors with a typed provider_error when no canned response matches', async () => {
    const h = make_mock_harness({ responses: [{ match: 'yes', output: 'x' }] })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'no' },
      ctx
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('provider_error')
  })

  test('emits canned provider events in order before returning', async () => {
    const events: EngineEvent[] = []
    const ctx = make_context({ emit: (e) => events.push(e) })
    const h = make_mock_harness({
      responses: [
        {
          match: 'go',
          output: 'done',
          events: [
            { type: 'message_start' },
            { type: 'content_block_delta', text: 'he' },
            { type: 'content_block_delta', text: 'llo' },
            { type: 'message_stop' },
          ],
        },
      ],
    })
    await h.execute({ agent_id: 'a', model: 'm', system: 's', input: 'go' }, ctx)
    const inner_types = events
      .filter((e) => e.type === 'provider')
      .map((e) => (e as Extract<EngineEvent, { type: 'provider' }>).event.type)
    expect(inner_types).toEqual([
      'message_start',
      'content_block_delta',
      'content_block_delta',
      'message_stop',
    ])
  })

  test('honors ctx.abort during configured latency', async () => {
    const controller = new AbortController()
    const h = make_mock_harness({
      responses: [{ match: () => true, output: 'x', latency_ms: 5000 }],
    })
    const ctx = make_context({ abort: controller.signal })
    const pending = h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'hi' },
      ctx
    )
    setTimeout(() => controller.abort(), 20)
    const r = await pending
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('user_aborted')
  })
})
