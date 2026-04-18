// Targeted coverage for the small-but-important error/edge branches in
// harness-mock. Cross-cuts canned output, abort mid-stream, latency=0
// happy path, dynamic output function, fail_with, preview clipping,
// JSON.stringify fallback, and the network guard.

import { describe, expect, test } from 'vitest'
import { make_context } from 'foundry-core'
import { make_mock_harness } from '../index.ts'

describe('harness-mock branch coverage', () => {
  test('dynamic output function: receives input and returns the computed string', async () => {
    const h = make_mock_harness({
      responses: [{ match: () => true, output: (i: unknown) => `echo:${String(i)}` }],
    })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'hello' },
      ctx
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('echo:hello')
  })

  test('fail_with: short-circuits with the provided Result', async () => {
    const h = make_mock_harness({
      responses: [
        {
          match: () => true,
          output: 'unused',
          fail_with: (cfg) => ({
            ok: false,
            error: {
              kind: 'provider_error',
              step_id: cfg.agent_id,
              phase: 'run',
              provider: 'mock',
              cause: 'forced',
              message: 'fail_with',
            },
          }),
        },
      ],
    })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'x' },
      ctx
    )
    expect(r.ok).toBe(false)
  })

  test('aborts between canned events mid-stream', async () => {
    const ac = new AbortController()
    const h = make_mock_harness({
      responses: [
        {
          match: 'go',
          output: 'done',
          events: [
            { type: 'message_start' },
            { type: 'content_block_delta', text: 'hello' },
          ],
        },
      ],
    })
    const ctx = make_context({
      abort: ac.signal,
      emit: () => ac.abort('abort-mid-stream'),
    })
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'go' },
      ctx
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('user_aborted')
  })

  test('zero latency resolves without entering the sleep path', async () => {
    const h = make_mock_harness({
      responses: [{ match: 'hi', output: 'ok', latency_ms: 0 }],
    })
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'hi' },
      make_context()
    )
    expect(r.ok).toBe(true)
  })

  test('pre-aborted signal during latency resolves as user_aborted', async () => {
    const ac = new AbortController()
    ac.abort('already-aborted')
    const h = make_mock_harness({
      responses: [{ match: 'hi', output: 'ok', latency_ms: 1 }],
    })
    const ctx = make_context({ abort: ac.signal })
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'hi' },
      ctx
    )
    expect(r.ok).toBe(false)
  })

  test('safe_preview clips inputs longer than 120 characters', async () => {
    const long_input = 'x'.repeat(300)
    const h = make_mock_harness({ responses: [{ match: 'nothing', output: '' }] })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: long_input },
      ctx
    )
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'provider_error') {
      expect(r.error.message).toContain('...')
    }
  })

  test('stringify: non-string input round-trips through JSON.stringify', async () => {
    const h = make_mock_harness({
      responses: [{ match: '{"a":1}', output: 'matched-by-stringified' }],
    })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: { a: 1 } },
      ctx
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('matched-by-stringified')
  })

  test('stringify: circular input falls back to String() without throwing', async () => {
    type Circ = { self?: Circ }
    const circ: Circ = {}
    circ.self = circ
    const h = make_mock_harness({
      responses: [{ match: () => true, output: 'x' }],
    })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: circ as unknown },
      ctx
    )
    expect(r.ok).toBe(true)
  })

  test('forbid_network: guard raises when the globalThis flag is set', async () => {
    const g = globalThis as unknown as { __foundry_net_throw__?: boolean }
    g.__foundry_net_throw__ = true
    const h = make_mock_harness({
      responses: [{ match: 'x', output: 'ok' }],
      forbid_network: true,
    })
    const ctx = make_context()
    await expect(async () =>
      h.execute({ agent_id: 'a', model: 'm', system: 's', input: 'x' }, ctx)
    ).rejects.toThrow(/network access is forbidden/)
    delete g.__foundry_net_throw__
  })
})
