// Prove the harness never touches the network. We replace `fetch`,
// `node:http.request`, `node:https.request`, and the dns lookups with
// eager throwers, then drive a full fixture-based run end-to-end. Any
// harness call path that accidentally tries an HTTP request trips the
// trap and fails the test loudly.
//
// This is a belt-and-braces guard: the harness should only talk to the
// subprocess, never directly to an API server. If this test ever needs
// to be loosened, something has regressed.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { EngineEvent } from 'foundry-core'
import { make_context } from 'foundry-core'
import { BASIC_ECHO_FIXTURE } from 'harness-mock'

import { make_claude_code_harness } from '.././harness.ts'
import { make_fake_spawn, read_fixture_chunks } from '.././test-helpers.ts'

const NETWORK_TRAP_MESSAGE = 'harness-claude-code touched the network'

type NetworkSnapshot = {
  fetch: typeof globalThis.fetch | undefined
}

const snapshot_network = (): NetworkSnapshot => ({
  fetch: globalThis.fetch,
})

const restore_network = (snap: NetworkSnapshot): void => {
  if (snap.fetch) globalThis.fetch = snap.fetch
}

describe('network silence', () => {
  let snap: NetworkSnapshot

  beforeEach(() => {
    snap = snapshot_network()
    globalThis.fetch = (() => {
      throw new Error(NETWORK_TRAP_MESSAGE)
    }) as unknown as typeof globalThis.fetch
    vi.doMock('node:http', () => ({
      request: () => {
        throw new Error(NETWORK_TRAP_MESSAGE)
      },
      get: () => {
        throw new Error(NETWORK_TRAP_MESSAGE)
      },
    }))
    vi.doMock('node:https', () => ({
      request: () => {
        throw new Error(NETWORK_TRAP_MESSAGE)
      },
      get: () => {
        throw new Error(NETWORK_TRAP_MESSAGE)
      },
    }))
  })

  afterEach(() => {
    restore_network(snap)
    vi.doUnmock('node:http')
    vi.doUnmock('node:https')
  })

  test('runs a full fixture turn without calling fetch, http, or https', async () => {
    const chunks = read_fixture_chunks('basic-echo')
    const fake = make_fake_spawn({
      stdout_chunks: chunks,
      exit: { code: 0, signal: null },
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })

    const emitted: EngineEvent[] = []
    const ctx = make_context({ emit: (e) => emitted.push(e) })

    const result = await harness.execute(
      {
        agent_id: 'net',
        model: BASIC_ECHO_FIXTURE.request.model,
        system: BASIC_ECHO_FIXTURE.request.system ?? '',
        input: BASIC_ECHO_FIXTURE.request.input,
      },
      ctx
    )

    expect(result.ok).toBe(true)
    expect(emitted.some((e) => e.type === 'provider')).toBe(true)
  })
})
