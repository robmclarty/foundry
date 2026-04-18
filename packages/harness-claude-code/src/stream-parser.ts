// Newline-delimited JSON parser plus translator from Claude Code's
// stream-json events to foundry `ProviderEvent`s.
//
// The parser is split in two passes on purpose. The first pass reassembles
// UTF-8 chunks into whole JSON lines; the second pass decodes a line into
// one or more `ProviderEvent`s. Splitting the passes lets tests hammer the
// chunk boundary without caring about decoder semantics, and lets the
// decoder be driven by recorded fixtures without a live subprocess.

import { parse_tagged_object, type ProviderEvent } from 'foundry-core'

/**
 * State threaded through {@link feed_chunk}. Callers create one with
 * {@link make_line_buffer} and hand it back in on every chunk; the buffer
 * accumulates partial trailing data across calls.
 *
 * @example
 * const buf = make_line_buffer()
 * const lines = feed_chunk(buf, Buffer.from('{"a":1}\n{"b":'))
 * // → ['{"a":1}'], buf remembers '{"b":'
 */
type LineBuffer = {
  partial: string
}

/**
 * Construct a fresh {@link LineBuffer}.
 *
 * @example
 * const buf = make_line_buffer()
 */
export const make_line_buffer = (): LineBuffer => ({ partial: '' })

const text_decoder = new TextDecoder('utf-8', { fatal: false })

/**
 * Feed a chunk (Buffer or string) into a {@link LineBuffer}. Returns every
 * complete line the chunk produced, preserving any trailing partial data
 * inside the buffer for the next call. Empty lines are dropped so the
 * caller never receives a blank line.
 *
 * @example
 * const lines = feed_chunk(buf, chunk)
 * for (const line of lines) handle(line)
 */
export const feed_chunk = (
  buffer: LineBuffer,
  chunk: string | Uint8Array
): readonly string[] => {
  const text =
    typeof chunk === 'string' ? chunk : text_decoder.decode(chunk, { stream: true })
  buffer.partial += text
  if (!buffer.partial.includes('\n')) return []
  const pieces = buffer.partial.split('\n')
  // The last piece is either the remaining partial (no trailing newline) or
  // empty (trailing newline present); either way it stays in the buffer.
  const tail = pieces.pop()
  buffer.partial = tail ?? ''
  return pieces.filter((p) => p.length > 0)
}

/**
 * Flush anything still pending in the buffer as a single line, clearing
 * the buffer. Used at end-of-stream to pick up a final JSON object that
 * lacked a trailing newline.
 *
 * @example
 * const trailing = drain_line_buffer(buf)
 */
export const drain_line_buffer = (buffer: LineBuffer): string | undefined => {
  const pending = buffer.partial.trim()
  buffer.partial = ''
  return pending.length > 0 ? pending : undefined
}

/**
 * Outcome of decoding a single stream-json line. Either the line was parsed
 * and translated into zero or more `ProviderEvent`s (with the raw JSON for
 * usage accounting), or the line is malformed. Recoverable malformed lines
 * (a blob that isn't JSON at all — banner output, for instance) can be
 * dropped; unrecoverable ones surface as `kind: 'fatal'` so the harness
 * can fail the agent with `ProviderError`.
 *
 * @example
 * const d = decode_line(line)
 * if (d.kind === 'fatal') return err(provider_error({ ... }))
 */
type LineDecode =
  | { readonly kind: 'events'; readonly events: readonly ProviderEvent[]; readonly raw: unknown }
  | { readonly kind: 'drop'; readonly reason: string }
  | { readonly kind: 'fatal'; readonly reason: string; readonly raw: string }

/**
 * Parse a stream-json line into a {@link LineDecode}. Any JSON object the
 * parser does not recognise (new CLI-side event types, say) decodes as
 * `drop` with a reason that names the unrecognised shape; an outright
 * malformed line decodes as `fatal` so the caller can surface a
 * `ProviderError`.
 *
 * @example
 * const d = decode_line('{"type":"assistant","message":{"content":[{"type":"text","text":"hi"}]}}')
 * if (d.kind === 'events') console.log(d.events)
 */
export const decode_line = (line: string): LineDecode => {
  const trimmed = line.trim()
  if (trimmed.length === 0) return { kind: 'drop', reason: 'empty' }
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    // Non-JSON text on stdout is recoverable — the CLI has been known to
    // print a banner line or two before the stream proper starts. We drop
    // it but name the reason.
    return { kind: 'drop', reason: `non_json_line: ${preview(trimmed)}` }
  }
  const parsed = parse_tagged_object(trimmed)
  switch (parsed.kind) {
    case 'syntax_error':
      return { kind: 'fatal', reason: parsed.message, raw: preview(trimmed) }
    case 'shape_mismatch':
      return { kind: 'drop', reason: `shape_mismatch: ${parsed.message}` }
    case 'ok': {
      const events = translate(parsed.value.type, parsed.value)
      return { kind: 'events', events, raw: parsed.value }
    }
  }
}

const translate = (type_field: string, raw: Record<string, unknown>): readonly ProviderEvent[] => {
  switch (type_field) {
    case 'system': {
      const payload = raw['subtype'] === 'init' ? { subtype: 'init' as const } : undefined
      return [payload ? { type: 'message_start', payload } : { type: 'message_start' }]
    }
    case 'assistant':
      return translate_assistant(raw)
    case 'user':
      return translate_user(raw)
    case 'result':
      return translate_result(raw)
    case 'error': {
      const message =
        typeof raw['error'] === 'string'
          ? raw['error']
          : typeof raw['message'] === 'string'
            ? raw['message']
            : 'unknown claude-cli error'
      return [{ type: 'error', message, cause: raw }]
    }
    default:
      return []
  }
}

const message_content_blocks = (raw: Record<string, unknown>): readonly Record<string, unknown>[] => {
  const message = raw['message']
  if (!is_object(message)) return []
  const content = message['content']
  if (!Array.isArray(content)) return []
  return content.filter(is_object)
}

const block_to_assistant_event = (block: Record<string, unknown>): ProviderEvent | undefined => {
  const block_type = block['type']
  if (block_type === 'text') {
    const text = typeof block['text'] === 'string' ? block['text'] : ''
    return text.length > 0 ? { type: 'content_block_delta', text } : undefined
  }
  if (block_type === 'tool_use') {
    const tool_name = typeof block['name'] === 'string' ? block['name'] : ''
    const tool_use_id = typeof block['id'] === 'string' ? block['id'] : ''
    return { type: 'tool_use', tool_name, tool_use_id, tool_input: block['input'] }
  }
  return undefined
}

const translate_assistant = (raw: Record<string, unknown>): readonly ProviderEvent[] => {
  const out: ProviderEvent[] = []
  for (const block of message_content_blocks(raw)) {
    const event = block_to_assistant_event(block)
    if (event) out.push(event)
  }
  return out
}

// A `user` line carries tool-result content the CLI echoes back. We
// forward as `tool_result` so consumers of `ctx.emit` see the full loop.
const translate_user = (raw: Record<string, unknown>): readonly ProviderEvent[] => {
  const out: ProviderEvent[] = []
  for (const block of message_content_blocks(raw)) {
    if (block['type'] !== 'tool_result') continue
    const tool_use_id = typeof block['tool_use_id'] === 'string' ? block['tool_use_id'] : ''
    const result = block['content'] ?? block['result']
    out.push({ type: 'tool_result', tool_use_id, result })
  }
  return out
}

const message_stop_event = (raw: Record<string, unknown>): ProviderEvent => {
  const subtype = typeof raw['subtype'] === 'string' ? raw['subtype'] : undefined
  return subtype ? { type: 'message_stop', reason: subtype } : { type: 'message_stop' }
}

const usage_event_from_result = (raw: Record<string, unknown>): ProviderEvent | undefined => {
  const delta = extract_usage(raw)
  if (!delta) return undefined
  return {
    type: 'usage',
    ...(delta.tokens !== undefined ? { tokens: delta.tokens } : {}),
    ...(delta.usd !== undefined ? { usd: delta.usd } : {}),
  }
}

// Emit `message_stop` before `usage` to match the canonical fixture shape
// pinned by harness-mock in Phase 1. Both events come from the same `result`
// line; the ordering is a convention, not a property of the CLI.
const translate_result = (raw: Record<string, unknown>): readonly ProviderEvent[] => {
  const events: ProviderEvent[] = [message_stop_event(raw)]
  const usage = usage_event_from_result(raw)
  if (usage) events.push(usage)
  return events
}

const is_object = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const to_number = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined)

const preview = (s: string): string => (s.length > 80 ? `${s.slice(0, 77)}...` : s)

/**
 * Quick accessor for the final plain-text output the CLI produces. The
 * `result` event carries a top-level `result` string; the harness surfaces
 * that as the agent's final output so a caller does not have to reconstruct
 * it from `content_block_delta` events.
 *
 * @example
 * const output = extract_result_text(raw) ?? ''
 */
export const extract_result_text = (raw: unknown): string | undefined => {
  if (!is_object(raw)) return undefined
  if (raw['type'] !== 'result') return undefined
  const value = raw['result']
  return typeof value === 'string' ? value : undefined
}

/**
 * Usage delta extracted from a stream-json event. Callers use this to
 * update a `Budget` and decide whether the subprocess should be torn down
 * mid-turn. Undefined fields mean the event did not name that dimension.
 *
 * @example
 * const u = extract_usage(raw)
 * if (u) budget.record(u)
 */
export const extract_usage = (
  raw: unknown
): { tokens?: number; usd?: number } | undefined => {
  if (!is_object(raw)) return undefined
  if (raw['type'] !== 'result') return undefined
  const usage = raw['usage']
  if (!is_object(usage)) return undefined
  const input_tokens = to_number(usage['input_tokens'])
  const output_tokens = to_number(usage['output_tokens'])
  const cost = to_number(raw['total_cost_usd'])
  const out: { tokens?: number; usd?: number } = {}
  if (input_tokens !== undefined || output_tokens !== undefined) {
    out.tokens = (input_tokens ?? 0) + (output_tokens ?? 0)
  }
  if (cost !== undefined) out.usd = cost
  return out.tokens === undefined && out.usd === undefined ? undefined : out
}
