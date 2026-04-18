// Tool-loop unit tests. Cover dispatch, shallow shape validation, malformed
// tracker, and message encoding.

import { describe, expect, test } from 'vitest'
import type { Context, Tool } from 'foundry-core'
import { make_context, ok, err } from 'foundry-core'

import {
  dispatch_tool,
  encode_tool_result_message,
  encode_user_message,
  make_malformed_tracker,
  shallow_validate,
} from '.././tool-loop.ts'

const make_tool = (overrides: Partial<Tool> & Pick<Tool, 'name'>): Tool => ({
  name: overrides.name,
  description: overrides.description ?? 'a tool',
  input_schema: overrides.input_schema ?? { type: 'object' },
  run:
    overrides.run ??
    (async () => ok('done')),
})

describe('dispatch_tool', () => {
  test('flags built-in tool names as CLI-handled without invocation', async () => {
    const ctx: Context = make_context()

    const d = await dispatch_tool(
      { tool_name: 'bash', tool_input: {}, tool_use_id: 't1' },
      [],
      ctx
    )

    expect(d.kind).toBe('builtin')
  })

  test('runs the foundry tool and returns its stringified output', async () => {
    const tool = make_tool({ name: 'now', run: async () => ok(42) })

    const d = await dispatch_tool(
      { tool_name: 'now', tool_input: {}, tool_use_id: 't1' },
      [tool],
      make_context()
    )

    expect(d.kind).toBe('foundry_result')
    if (d.kind === 'foundry_result') {
      expect(d.content).toBe('42')
      expect(d.is_error).toBe(false)
    }
  })

  test('surfaces an is_error foundry_result when schema shape rejects args', async () => {
    const tool = make_tool({
      name: 'weather',
      input_schema: { type: 'object', required: ['city'] },
    })

    const d = await dispatch_tool(
      { tool_name: 'weather', tool_input: {}, tool_use_id: 't1' },
      [tool],
      make_context()
    )

    expect(d.kind).toBe('foundry_result')
    if (d.kind === 'foundry_result') {
      expect(d.is_error).toBe(true)
      expect(d.validation_issues).toBeDefined()
      expect(d.validation_issues?.[0]?.path).toEqual(['city'])
      const cause = JSON.parse(d.content) as { kind: string; schema_name: string }
      expect(cause.kind).toBe('schema_violation')
      expect(cause.schema_name).toBe('weather.input')
    }
  })

  test('surfaces an is_error foundry_result when the tool body throws', async () => {
    const tool = make_tool({
      name: 'broken',
      run: async () => {
        throw new Error('exploded')
      },
    })

    const d = await dispatch_tool(
      { tool_name: 'broken', tool_input: {}, tool_use_id: 't1' },
      [tool],
      make_context()
    )

    expect(d.kind).toBe('foundry_result')
    if (d.kind === 'foundry_result') {
      expect(d.is_error).toBe(true)
      expect(d.content).toContain('exploded')
    }
  })

  test('surfaces an is_error foundry_result when the tool returns a failure', async () => {
    const tool = make_tool({
      name: 'picky',
      run: async () =>
        err({
          kind: 'provider_error',
          step_id: 'picky',
          phase: 'run',
          provider: 'picky',
          cause: 'nope',
          message: 'nope',
        }),
    })

    const d = await dispatch_tool(
      { tool_name: 'picky', tool_input: {}, tool_use_id: 't1' },
      [tool],
      make_context()
    )

    expect(d.kind).toBe('foundry_result')
    if (d.kind === 'foundry_result') expect(d.is_error).toBe(true)
  })

  test('returns fatal when the tool is neither built-in nor declared', async () => {
    const d = await dispatch_tool(
      { tool_name: 'unknown', tool_input: {}, tool_use_id: 't1' },
      [],
      make_context()
    )

    expect(d.kind).toBe('fatal')
  })
})

describe('shallow_validate', () => {
  test('accepts an object when schema is type: object', () => {
    expect(shallow_validate({ a: 1 }, { type: 'object' }).ok).toBe(true)
  })

  test('rejects a non-object when schema is type: object', () => {
    expect(shallow_validate('not-an-object', { type: 'object' }).ok).toBe(false)
  })

  test('rejects an object missing a required key', () => {
    const v = shallow_validate({}, { type: 'object', required: ['name'] })
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.error).toContain('name')
  })

  test('accepts any value when no type is declared', () => {
    expect(shallow_validate({ a: 1 }, {}).ok).toBe(true)
    expect(shallow_validate('x', {}).ok).toBe(true)
  })
})

describe('malformed tracker', () => {
  test('records failures and reports exhaustion at the ceiling', () => {
    const t = make_malformed_tracker(2)

    t.record_failure('foo')
    expect(t.exhausted('foo')).toBe(false)
    t.record_failure('foo')
    expect(t.exhausted('foo')).toBe(true)
  })

  test('resets the counter on success', () => {
    const t = make_malformed_tracker(2)

    t.record_failure('foo')
    t.record_success('foo')

    expect(t.failures('foo')).toBe(0)
    expect(t.exhausted('foo')).toBe(false)
  })
})

describe('message encoding', () => {
  test('encode_user_message produces a stream-json user line', () => {
    const s = encode_user_message('hello')

    expect(JSON.parse(s)).toEqual({
      type: 'user',
      message: { role: 'user', content: 'hello' },
    })
  })

  test('encode_tool_result_message produces a tool_result content block', () => {
    const s = encode_tool_result_message('t1', 'ok', false)

    expect(JSON.parse(s)).toEqual({
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }],
      },
    })
  })

  test('encode_tool_result_message sets is_error for failed tools', () => {
    const s = encode_tool_result_message('t1', 'boom', true)

    const parsed = JSON.parse(s) as { message: { content: [{ is_error?: boolean }] } }
    expect(parsed.message.content[0]?.is_error).toBe(true)
  })
})
