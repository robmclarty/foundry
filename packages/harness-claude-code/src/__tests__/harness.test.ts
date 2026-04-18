// End-to-end harness tests against a stubbed subprocess. Each test sets
// up a fake spawn script that simulates the CLI's behaviour for the case
// under test, runs the harness, and asserts the observed events + final
// Result.

import { describe, expect, test } from 'vitest'

import type {
  AgentExecutionConfig,
  Capability,
  Context,
  EngineEvent,
  ProviderEvent,
  Tool,
} from 'foundry-core'
import { make_budget, make_context, ok } from 'foundry-core'

import {
  CLAUDE_CODE_CAPABILITIES,
  MISSING_CLI_MESSAGE,
  NOT_LOGGED_IN_MESSAGE,
  make_claude_code_harness,
} from '.././index.ts'
import { make_fake_spawn, read_fixture_chunks } from '.././test-helpers.ts'

const base_exec: AgentExecutionConfig = {
  agent_id: 'test_agent',
  model: 'claude-haiku-4-5-20251001',
  system: 'you summarize',
  input: 'hello',
}

type Observation = {
  ctx: Context
  events: EngineEvent[]
  provider_events: ProviderEvent[]
}

const observe = (overrides: Partial<Parameters<typeof make_context>[0]> = {}): Observation => {
  const events: EngineEvent[] = []
  const ctx = make_context({ emit: (e) => events.push(e), ...overrides })
  return {
    ctx,
    events,
    get provider_events() {
      return events
        .filter((e) => e.type === 'provider')
        .map((e) => e.event)
    },
  }
}

describe('make_claude_code_harness — happy path', () => {
  test('spawns claude --print --output-format stream-json with cwd and env', async () => {
    const fake = make_fake_spawn({ stdout_chunks: [...read_fixture_chunks('basic-echo')] })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe({ cwd: '/tmp/repo' })

    await harness.execute(base_exec, obs.ctx)

    const call = fake.calls[0]
    if (call === undefined) throw new Error('expected a subprocess invocation')
    expect(call.args.argv).toEqual(expect.arrayContaining(['--print', '--output-format', 'stream-json']))
    expect(call.args.cwd).toBe('/tmp/repo')
    expect(call.args.binary).toBe('claude')
  })

  test('streams provider events end-to-end without intermediate buffering', async () => {
    const fake = make_fake_spawn({ stdout_chunks: [...read_fixture_chunks('basic-echo')] })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe()

    const r = await harness.execute(base_exec, obs.ctx)

    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('hello world')
    const types = obs.provider_events.map((e) => e.type)
    expect(types).toEqual([
      'message_start',
      'content_block_delta',
      'content_block_delta',
      'content_block_delta',
      'message_stop',
      'usage',
    ])
  })

  test('subscribe-early: a listener added before execute sees events in streaming order', async () => {
    const fake = make_fake_spawn({ stdout_chunks: [...read_fixture_chunks('basic-echo')] })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const subscriber: ProviderEvent[] = []
    const ctx = make_context({
      emit: (e) => {
        if (e.type === 'provider') subscriber.push(e.event)
      },
    })

    await harness.execute(base_exec, ctx)

    expect(subscriber.map((e) => e.type)).toEqual([
      'message_start',
      'content_block_delta',
      'content_block_delta',
      'content_block_delta',
      'message_stop',
      'usage',
    ])
  })
})

describe('make_claude_code_harness — partial chunks', () => {
  test('reassembles JSON lines split across arbitrary byte boundaries', async () => {
    const stream = [...read_fixture_chunks('basic-echo')].join('')
    // Slice the combined stream into 7-byte chunks.
    const chunks: string[] = []
    for (let i = 0; i < stream.length; i += 7) chunks.push(stream.slice(i, i + 7))
    const fake = make_fake_spawn({ stdout_chunks: chunks })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe()

    const r = await harness.execute(base_exec, obs.ctx)

    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('hello world')
  })

  test('recoverable non-JSON lines are dropped; the turn completes', async () => {
    const stream = [
      'welcome to claude code CLI\n',
      ...read_fixture_chunks('basic-echo'),
    ]
    const fake = make_fake_spawn({ stdout_chunks: stream })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe()

    const r = await harness.execute(base_exec, obs.ctx)

    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('hello world')
  })

  test('unrecoverable malformed JSON surfaces provider_error naming what could not be parsed', async () => {
    const fake = make_fake_spawn({
      stdout_chunks: ['{"type":"assistant","message":{this is not json}\n'],
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe()

    const r = await harness.execute(base_exec, obs.ctx)

    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('provider_error')
      if (r.error.kind === 'provider_error') {
        expect(r.error.message).toContain('malformed stream-json')
      }
    }
  })
})

describe('make_claude_code_harness — timeouts', () => {
  test('startup timeout fires when the CLI never produces output', async () => {
    const fake = make_fake_spawn({
      startup_delay_ms: 1000,
      stdout_chunks: [],
      respect_signals: true,
    })
    const harness = make_claude_code_harness({
      spawn_fn: fake.spawn,
      startup_timeout_ms: 30,
      sigkill_grace_ms: 10,
    })
    const obs = observe()

    const r = await harness.execute(base_exec, obs.ctx)

    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('timeout')
  }, 5000)

  test('stall timeout fires on silence between chunks', async () => {
    const lines = [...read_fixture_chunks('basic-echo')]
    const first = lines[0]
    if (first === undefined) throw new Error('basic-echo fixture is empty')
    const fake = make_fake_spawn({
      stdout_chunks: [first],
      respect_signals: true,
    })
    const harness = make_claude_code_harness({
      spawn_fn: fake.spawn,
      startup_timeout_ms: 5000,
      stall_timeout_ms: 30,
      sigkill_grace_ms: 10,
    })
    const obs = observe()

    const r = await harness.execute(base_exec, obs.ctx)

    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('timeout')
  }, 5000)
})

describe('make_claude_code_harness — abort propagation', () => {
  test('ctx.abort SIGTERMs the child and returns user_aborted within seconds', async () => {
    const controller = new AbortController()
    const fake = make_fake_spawn({
      startup_delay_ms: 50,
      stdout_chunks: [...read_fixture_chunks('basic-echo')],
      respect_signals: true,
    })
    const harness = make_claude_code_harness({
      spawn_fn: fake.spawn,
      sigkill_grace_ms: 100,
    })
    const obs = observe({ abort: controller.signal })
    const t_start = Date.now()
    const pending = harness.execute(base_exec, obs.ctx)
    setTimeout(() => controller.abort(), 10)

    const r = await pending

    expect(Date.now() - t_start).toBeLessThan(5000)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('user_aborted')
    expect(fake.calls[0]?.signals_received).toContain('SIGTERM')
  }, 10_000)
})

describe('make_claude_code_harness — budget', () => {
  test('exhausted token budget SIGTERMs the subprocess and returns budget_exceeded', async () => {
    const fake = make_fake_spawn({
      stdout_chunks: [
        '{"type":"system","subtype":"init"}\n',
        '{"type":"result","subtype":"end_turn","result":"long","usage":{"input_tokens":1000,"output_tokens":1000}}\n',
      ],
      respect_signals: true,
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn, sigkill_grace_ms: 10 })
    const ctx = make_context({ budget: make_budget({ tokens: 100 }) })

    const r = await harness.execute(base_exec, ctx)

    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('budget_exceeded')
    expect(fake.calls[0]?.signals_received).toContain('SIGTERM')
  })
})

describe('make_claude_code_harness — tool loop', () => {
  test('dispatches a foundry tool, posts the result, and finishes the turn', async () => {
    const now_tool: Tool = {
      name: 'now',
      description: 'returns a timestamp',
      input_schema: { type: 'object' },
      run: async () => ok(1_700_000_000),
    }
    const fake = make_fake_spawn({
      stdout_chunks: [
        '{"type":"system","subtype":"init"}\n',
        '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"now","input":{}}]}}\n',
      ],
      on_tool_result: () => [
        '{"type":"assistant","message":{"content":[{"type":"text","text":"now: 1700000000"}]}}\n',
        '{"type":"result","subtype":"end_turn","result":"now: 1700000000","usage":{"input_tokens":5,"output_tokens":5}}\n',
      ],
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe()

    const r = await harness.execute({ ...base_exec, tools: [now_tool] }, obs.ctx)

    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('now: 1700000000')
    const stdin_writes = fake.calls[0]?.stdin_writes ?? []
    // First line is the initial user message; second is the tool_result.
    expect(stdin_writes[0]).toContain('"type":"user"')
    expect(stdin_writes.some((s) => s.includes('"tool_result"'))).toBe(true)
  })

  test('malformed-args retry exhausts and surfaces schema_violation', async () => {
    const weather: Tool = {
      name: 'weather',
      description: 'looks up weather',
      input_schema: { type: 'object', required: ['city'] },
      run: async () => ok('sunny'),
    }
    const repeating_tool_calls = Array.from({ length: 4 }, (_, i) =>
      `{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t${i}","name":"weather","input":{}}]}}\n`
    )
    const first_tool_call = repeating_tool_calls[0]
    if (first_tool_call === undefined) throw new Error('Array.from produced zero elements')
    const fake = make_fake_spawn({
      stdout_chunks: [
        '{"type":"system","subtype":"init"}\n',
        first_tool_call,
      ],
      on_tool_result: () => {
        const next = repeating_tool_calls.shift()
        return next === undefined ? undefined : [next]
      },
      respect_signals: true,
    })
    const harness = make_claude_code_harness({
      spawn_fn: fake.spawn,
      malformed_tool_ceiling: 3,
      sigkill_grace_ms: 10,
    })
    const obs = observe()

    const r = await harness.execute({ ...base_exec, tools: [weather] }, obs.ctx)

    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('schema_violation')
      if (r.error.kind === 'schema_violation') {
        expect(r.error.schema_name).toBe('weather.input')
        expect(r.error.issues.length).toBeGreaterThan(0)
        expect(r.error.issues[0]?.message).toContain('city')
        expect(r.error.issues[0]?.path).toEqual(['city'])
      }
    }
  })

  test('tool_result posted to the CLI embeds a schema_violation cause', async () => {
    const weather: Tool = {
      name: 'weather',
      description: 'looks up weather',
      input_schema: { type: 'object', required: ['city'] },
      run: async () => ok('sunny'),
    }
    const fake = make_fake_spawn({
      stdout_chunks: [
        '{"type":"system","subtype":"init"}\n',
        '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"weather","input":{}}]}}\n',
      ],
      // After the malformed tool_result goes in, the model corrects itself and
      // ends the turn. This lets us inspect what the CLI was handed.
      on_tool_result: () => [
        '{"type":"assistant","message":{"content":[{"type":"text","text":"bye"}]}}\n',
        '{"type":"result","subtype":"end_turn","result":"bye","usage":{"input_tokens":1,"output_tokens":1}}\n',
      ],
    })
    const harness = make_claude_code_harness({
      spawn_fn: fake.spawn,
      malformed_tool_ceiling: 5,
    })
    const obs = observe()

    const r = await harness.execute({ ...base_exec, tools: [weather] }, obs.ctx)

    expect(r.ok).toBe(true)
    const stdin_writes = fake.calls[0]?.stdin_writes ?? []
    const tool_result_write = stdin_writes.find((w) => w.includes('"tool_result"'))
    expect(tool_result_write).toBeDefined()
    if (tool_result_write === undefined) throw new Error('no tool_result write')
    // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
    const parsed = JSON.parse(tool_result_write) as {
      message: { content: readonly { content: string; is_error?: boolean }[] }
    }
    const body = parsed.message.content[0]?.content
    if (body === undefined) throw new Error('no tool_result content')
    // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
    const cause = JSON.parse(body) as {
      kind: string
      schema_name: string
      issues: readonly { path: readonly string[]; message: string }[]
    }
    expect(cause.kind).toBe('schema_violation')
    expect(cause.schema_name).toBe('weather.input')
    expect(cause.issues[0]?.path).toEqual(['city'])
    expect(parsed.message.content[0]?.is_error).toBe(true)
  })

  test('passes through built-in named tools without foundry-side wrapping', async () => {
    const fake = make_fake_spawn({
      stdout_chunks: [
        '{"type":"system","subtype":"init"}\n',
        '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"bash","input":{"cmd":"ls"}}]}}\n',
        '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"README.md"}]}}\n',
        '{"type":"assistant","message":{"content":[{"type":"text","text":"saw: README.md"}]}}\n',
        '{"type":"result","subtype":"end_turn","result":"saw: README.md","usage":{"input_tokens":5,"output_tokens":5}}\n',
      ],
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe()

    const r = await harness.execute(
      { ...base_exec, capabilities: { named_tools: ['bash'] } },
      obs.ctx
    )

    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.output).toBe('saw: README.md')
    // We never wrote a tool_result ourselves; the CLI handled it.
    const stdin_writes = fake.calls[0]?.stdin_writes ?? []
    expect(stdin_writes.some((s) => s.includes('"tool_result"'))).toBe(false)
  })
})

describe('make_claude_code_harness — capability mismatch', () => {
  test('requesting an unsupported capability surfaces harness_unavailable', async () => {
    const narrowed: ReadonlySet<Capability> = new Set<Capability>(['streaming', 'system_prompt'])
    const fake = make_fake_spawn({ stdout_chunks: [] })
    const harness = make_claude_code_harness({
      spawn_fn: fake.spawn,
      capabilities: narrowed,
    })
    const obs = observe()

    const r = await harness.execute(
      { ...base_exec, capabilities: { skills: ['game-dev'] } },
      obs.ctx
    )

    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('harness_unavailable')
      if (r.error.kind === 'harness_unavailable') {
        expect(r.error.reason).toContain('skills')
      }
    }
    // Should not have spawned the subprocess.
    expect(fake.calls).toHaveLength(0)
  })
})

describe('make_claude_code_harness — missing CLI', () => {
  test('synchronous ENOENT from spawn surfaces harness_unavailable', async () => {
    const err = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' })
    const fake = make_fake_spawn({ throw_synchronously: err })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe()

    const r = await harness.execute(base_exec, obs.ctx)

    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('harness_unavailable')
      if (r.error.kind === 'harness_unavailable') {
        expect(r.error.reason).toBe(MISSING_CLI_MESSAGE)
        expect(r.error.reason).toContain('Claude Code CLI not found')
      }
    }
  })
})

describe('make_claude_code_harness — not logged in', () => {
  test('stderr auth signature surfaces harness_unavailable', async () => {
    const fake = make_fake_spawn({
      stdout_chunks: [],
      stderr_chunks: ['Error: not logged in. Please run `claude /login`.\n'],
      exit: { code: 1, signal: null },
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe()

    const r = await harness.execute(base_exec, obs.ctx)

    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('harness_unavailable')
      if (r.error.kind === 'harness_unavailable') {
        expect(r.error.reason).toBe(NOT_LOGGED_IN_MESSAGE)
      }
    }
  })
})

describe('make_claude_code_harness — working directory', () => {
  test('forwards ctx.cwd to the subprocess', async () => {
    const fake = make_fake_spawn({ stdout_chunks: [...read_fixture_chunks('basic-echo')] })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const obs = observe({ cwd: '/some/workspace' })

    await harness.execute(base_exec, obs.ctx)

    expect(fake.calls[0]?.args.cwd).toBe('/some/workspace')
  })
})

describe('make_claude_code_harness — capability declaration', () => {
  test('declares exactly the seven alpha capabilities by default', () => {
    const harness = make_claude_code_harness({ spawn_fn: make_fake_spawn({}).spawn })

    expect([...harness.capabilities].toSorted()).toEqual(
      [...CLAUDE_CODE_CAPABILITIES].toSorted()
    )
  })
})
