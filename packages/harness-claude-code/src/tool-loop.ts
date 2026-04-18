// Tool dispatch for Claude Code's stream-json protocol. When the CLI emits
// a `tool_use` event, the harness validates the input against the tool's
// own `input_schema` and calls `tool.run`. The `Result` is posted back on
// stdin as a `user` message with a `tool_result` content block.
//
// Built-in Claude Code tools (bash, text_editor, computer_use) forward
// through the CLI without a foundry-side implementation: the CLI reports
// the result on its event stream; the harness does not dispatch them.

import type { Context, Result, Tool } from 'foundry-core'
import { err, ok } from 'foundry-core'
import { CLAUDE_CODE_BUILTIN_TOOLS } from './capabilities.ts'

/**
 * Outcome of dispatching one `tool_use` event. Either the foundry-defined
 * tool ran and produced a stringified result to post back, or we recognised
 * the tool as built-in and deferred to the CLI, or the call failed.
 *
 * @example
 * const r = await dispatch_tool(evt, tools, ctx, 3)
 * if (r.kind === 'foundry_result') stdin.write(encode_tool_result(r))
 */
export type ToolDispatch =
  | {
      readonly kind: 'foundry_result'
      readonly tool_use_id: string
      readonly content: string
      readonly is_error: boolean
    }
  | { readonly kind: 'builtin'; readonly tool_name: string }
  | { readonly kind: 'fatal'; readonly reason: string }

/**
 * Dispatch one `tool_use` event. Looks the tool up by name; if found, validates
 * `tool_input` against the tool's `input_schema` (treating the schema as a
 * plain JSON schema — we only do a shape check, not a full JSON-schema
 * validator pass, and let the tool body do the heavy lifting), invokes
 * `tool.run`, and stringifies the result. Unknown tools surface as fatal so
 * the harness can decide whether to retry the turn.
 *
 * @example
 * const d = await dispatch_tool(
 *   { tool_name: 'now', tool_input: {}, tool_use_id: 't1' },
 *   tools,
 *   ctx,
 * )
 */
export const dispatch_tool = async (
  event: { readonly tool_name: string; readonly tool_input: unknown; readonly tool_use_id: string },
  tools: readonly Tool[],
  ctx: Context
): Promise<ToolDispatch> => {
  if (CLAUDE_CODE_BUILTIN_TOOLS.has(event.tool_name)) {
    return { kind: 'builtin', tool_name: event.tool_name }
  }
  const tool = tools.find((t) => t.name === event.tool_name)
  if (!tool) {
    return {
      kind: 'fatal',
      reason: `tool "${event.tool_name}" is not registered with the harness`,
    }
  }
  const validated = shallow_validate(event.tool_input, tool.input_schema)
  if (!validated.ok) {
    return {
      kind: 'foundry_result',
      tool_use_id: event.tool_use_id,
      content: `error: ${validated.error}`,
      is_error: true,
    }
  }
  let run_result: Result<unknown>
  try {
    run_result = await tool.run(validated.value, ctx)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    return {
      kind: 'foundry_result',
      tool_use_id: event.tool_use_id,
      content: `error: tool "${event.tool_name}" threw: ${message}`,
      is_error: true,
    }
  }
  if (!run_result.ok) {
    return {
      kind: 'foundry_result',
      tool_use_id: event.tool_use_id,
      content: `error: tool "${event.tool_name}" returned ${run_result.error.kind}`,
      is_error: true,
    }
  }
  return {
    kind: 'foundry_result',
    tool_use_id: event.tool_use_id,
    content: stringify_tool_output(run_result.value),
    is_error: false,
  }
}

const stringify_tool_output = (value: unknown): string => {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

/**
 * A soft shape check. A tool's input schema is an arbitrary JSON Schema
 * blob; running a full validator inside the harness would pull in a new
 * dependency (forbidden by constraints). Instead we check two obvious
 * shape mistakes — object-required and missing required keys — and let
 * the tool body raise on deeper mismatches. This is enough to catch the
 * "model sent garbage" case and count it toward the malformed-args retry
 * budget.
 *
 * @example
 * const v = shallow_validate(
 *   { n: 1 },
 *   { type: 'object', required: ['n'] },
 * )
 * if (!v.ok) console.error(v.error)
 */
export const shallow_validate = (
  input: unknown,
  schema: Readonly<Record<string, unknown>>
): { ok: true; value: unknown } | { ok: false; error: string } => {
  const expected_type = schema['type']
  if (expected_type === 'object') {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      return { ok: false, error: `expected object, got ${kind_name(input)}` }
    }
    const required = schema['required']
    if (Array.isArray(required)) {
      const in_obj = input as Record<string, unknown>
      for (const key of required) {
        if (typeof key !== 'string') continue
        if (!(key in in_obj)) {
          return { ok: false, error: `missing required field "${key}"` }
        }
      }
    }
  } else if (expected_type === 'string' && typeof input !== 'string') {
    return { ok: false, error: `expected string, got ${kind_name(input)}` }
  } else if (expected_type === 'number' && typeof input !== 'number') {
    return { ok: false, error: `expected number, got ${kind_name(input)}` }
  }
  return { ok: true, value: input }
}

const kind_name = (v: unknown): string => {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  return typeof v
}

/**
 * Encode a foundry-tool result as a `user` message suitable for writing to
 * the stream-json input pipe. The CLI consumes the resulting line and
 * forwards the content back to the model as a `tool_result` block.
 *
 * @example
 * stdin.write(`${encode_tool_result_message('t1', 'ok', false)}\n`)
 */
export const encode_tool_result_message = (
  tool_use_id: string,
  content: string,
  is_error: boolean
): string =>
  JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id,
          content,
          ...(is_error ? { is_error: true } : {}),
        },
      ],
    },
  })

/**
 * Encode an initial user turn as a stream-json input line. Used once at
 * the start of a tool-enabled agent call; plain (no-tools) agents write
 * the prompt as raw text on stdin instead.
 *
 * @example
 * stdin.write(`${encode_user_message('hello')}\n`)
 */
export const encode_user_message = (text: string): string =>
  JSON.stringify({
    type: 'user',
    message: { role: 'user', content: text },
  })

/**
 * Malformed-args retry tracker. The Claude CLI will keep calling tools
 * until the model ends the turn, which means a tool that consistently
 * rejects malformed input can loop forever. The tracker records per-tool
 * consecutive failures and reports when the ceiling is reached.
 *
 * @example
 * const tracker = make_malformed_tracker(3)
 * tracker.record_failure('bash')
 * if (tracker.exhausted('bash')) stop()
 */
export type MalformedTracker = {
  readonly record_failure: (tool_name: string) => void
  readonly record_success: (tool_name: string) => void
  readonly exhausted: (tool_name: string) => boolean
  readonly failures: (tool_name: string) => number
}

/**
 * Construct a {@link MalformedTracker} with the given ceiling. Failures
 * counted here reflect only the shape check in {@link shallow_validate};
 * genuine tool-body errors are not counted because they are typically not
 * the model's fault.
 *
 * @example
 * const tracker = make_malformed_tracker(3)
 */
export const make_malformed_tracker = (ceiling: number): MalformedTracker => {
  const counts = new Map<string, number>()
  return {
    record_failure: (name) => counts.set(name, (counts.get(name) ?? 0) + 1),
    record_success: (name) => counts.set(name, 0),
    exhausted: (name) => (counts.get(name) ?? 0) >= ceiling,
    failures: (name) => counts.get(name) ?? 0,
  }
}

/**
 * Re-export of `ok`/`err` so callers of the tool-loop module have the
 * Result constructors at hand without reaching into `foundry-core`
 * independently.
 *
 * @example
 * const r: Result<string> = ok('done')
 */
export { ok, err }
