// Network-silence test. Installs throwing stand-ins for fetch, node:http, and
// node:https. If any code path in make_mock_harness invokes one of them, the
// test fails.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { make_context } from 'foundry-core'
import { make_mock_harness } from '../index.ts'

const BOOM = (reason: string) => {
  throw new Error(`network access attempted: ${reason}`)
}

vi.mock('node:http', () => ({
  request: () => BOOM('http.request'),
  get: () => BOOM('http.get'),
}))
vi.mock('node:https', () => ({
  request: () => BOOM('https.request'),
  get: () => BOOM('https.get'),
}))

describe('network silence', () => {
  const original_fetch = globalThis.fetch

  beforeEach(() => {
    globalThis.fetch = vi.fn<() => never>(() => BOOM('fetch')) as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = original_fetch
    vi.restoreAllMocks()
  })

  test('exercising the mock harness does not call fetch/http/https', async () => {
    const h = make_mock_harness({
      responses: [
        {
          match: () => true,
          output: 'ok',
          events: [{ type: 'message_start' }, { type: 'message_stop' }],
        },
      ],
    })
    const ctx = make_context()
    const r = await h.execute(
      { agent_id: 'a', model: 'm', system: 's', input: 'hello' },
      ctx
    )
    expect(r.ok).toBe(true)
    expect((globalThis.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls).toHaveLength(0)
  })
})
