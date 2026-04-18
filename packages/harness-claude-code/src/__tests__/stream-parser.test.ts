// Unit tests for the stream-json line parser and event translator.
// Exercises partial-chunk resilience, malformed-JSON handling, and the
// translation contract from CLI events to foundry `ProviderEvent`s.

import { describe, expect, test } from 'vitest'

import type { ProviderEvent } from 'foundry-core'
import {
  decode_line,
  drain_line_buffer,
  extract_result_text,
  extract_usage,
  feed_chunk,
  make_line_buffer,
} from '.././stream-parser.ts'

describe('LineBuffer', () => {
  test('emits complete lines and remembers partial trailing data', () => {
    const buf = make_line_buffer()

    const first = feed_chunk(buf, '{"a":1}\n{"b":')
    const second = feed_chunk(buf, '2}\n{"c":3}\n')

    expect(first).toEqual(['{"a":1}'])
    expect(second).toEqual(['{"b":2}', '{"c":3}'])
  })

  test('handles a single line split across arbitrary byte boundaries', () => {
    const buf = make_line_buffer()
    const line = '{"type":"assistant","message":{"content":[{"type":"text","text":"hello world"}]}}'
    const collected: string[] = []

    for (let i = 0; i < line.length; i++) {
      const out = feed_chunk(buf, line[i] ?? '')
      collected.push(...out)
    }
    const final = feed_chunk(buf, '\n')
    collected.push(...final)

    expect(collected).toEqual([line])
  })

  test('drain_line_buffer flushes trailing partial data', () => {
    const buf = make_line_buffer()
    feed_chunk(buf, '{"a":1')

    const trailing = drain_line_buffer(buf)

    expect(trailing).toBe('{"a":1')
    expect(buf.partial).toBe('')
  })

  test('feeds a Buffer chunk as UTF-8', () => {
    const buf = make_line_buffer()
    const chunk = new TextEncoder().encode('{"type":"system","subtype":"init"}\n')

    const lines = feed_chunk(buf, chunk)

    expect(lines).toEqual(['{"type":"system","subtype":"init"}'])
  })
})

describe('decode_line', () => {
  test('translates a text-assistant line into content_block_delta', () => {
    const line = '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"hi"}]}}'

    const d = decode_line(line)

    expect(d.kind).toBe('events')
    if (d.kind === 'events') {
      expect(d.events).toEqual([{ type: 'content_block_delta', text: 'hi' }])
    }
  })

  test('translates a tool_use assistant line', () => {
    const line = '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"now","input":{}}]}}'

    const d = decode_line(line)

    expect(d.kind).toBe('events')
    if (d.kind === 'events') {
      expect(d.events).toEqual([
        { type: 'tool_use', tool_name: 'now', tool_use_id: 't1', tool_input: {} },
      ])
    }
  })

  test('translates a result line into message_stop + usage', () => {
    const line = '{"type":"result","subtype":"end_turn","result":"hello","usage":{"input_tokens":3,"output_tokens":4},"total_cost_usd":0.001}'

    const d = decode_line(line)

    expect(d.kind).toBe('events')
    if (d.kind === 'events') {
      expect(d.events).toEqual([
        { type: 'message_stop', reason: 'end_turn' },
        { type: 'usage', tokens: 7, usd: 0.001 },
      ])
    }
  })

  test('translates a system-init line into message_start', () => {
    const line = '{"type":"system","subtype":"init","session_id":"x"}'

    const d = decode_line(line)

    expect(d.kind).toBe('events')
    if (d.kind === 'events') {
      expect(d.events).toEqual([{ type: 'message_start', payload: { subtype: 'init' } }])
    }
  })

  test('drops a non-JSON banner line recoverably', () => {
    const d = decode_line('welcome to claude code CLI')

    expect(d.kind).toBe('drop')
    if (d.kind === 'drop') expect(d.reason).toContain('non_json_line')
  })

  test('surfaces unrecoverable malformed JSON as fatal', () => {
    const d = decode_line('{"type":"assistant","message":{broken json')

    expect(d.kind).toBe('fatal')
    if (d.kind === 'fatal') expect(d.reason.length).toBeGreaterThan(0)
  })

  test('drops unknown event types without fatal', () => {
    const d = decode_line('{"type":"unknown_new_event","payload":{}}')

    expect(d.kind).toBe('events')
    if (d.kind === 'events') expect(d.events).toEqual([])
  })
})

describe('result extractors', () => {
  test('extract_result_text pulls the result string', () => {
    const raw = { type: 'result', result: 'done' }

    expect(extract_result_text(raw)).toBe('done')
    expect(extract_result_text({ type: 'assistant' })).toBeUndefined()
  })

  test('extract_usage combines tokens and dollars', () => {
    const raw = { type: 'result', usage: { input_tokens: 5, output_tokens: 7 }, total_cost_usd: 0.002 }

    expect(extract_usage(raw)).toEqual({ tokens: 12, usd: 0.002 })
  })
})

describe('parity with the canonical event contract', () => {
  test('a full stream decodes into the expected sequence', () => {
    const lines = [
      '{"type":"system","subtype":"init","session_id":"x"}',
      '{"type":"assistant","message":{"content":[{"type":"text","text":"hello"}]}}',
      '{"type":"assistant","message":{"content":[{"type":"text","text":" world"}]}}',
      '{"type":"result","subtype":"end_turn","result":"hello world","usage":{"input_tokens":2,"output_tokens":2}}',
    ]
    const collected: ProviderEvent[] = []

    for (const line of lines) {
      const d = decode_line(line)
      if (d.kind === 'events') collected.push(...d.events)
    }

    expect(collected.map((e) => e.type)).toEqual([
      'message_start',
      'content_block_delta',
      'content_block_delta',
      'message_stop',
      'usage',
    ])
  })
})
