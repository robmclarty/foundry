// Tool dispatch for Claude Code's stream-json protocol. When the CLI emits
// a `tool_use` event, the harness validates the input against the tool's
// own `input_schema` and calls `tool.run`. The `Result` is posted back on
// stdin as a `user` message with a `tool_result` content block.
//
// Built-in Claude Code tools (bash, text_editor, computer_use) forward
// through the CLI without a foundry-side implementation: the CLI reports
// the result on its event stream; the harness does not dispatch them.

import type { Context, Result, SchemaViolation, Tool } from 'foundry-core'
import { schema_violation } from 'foundry-core'
import { CLAUDE_CODE_BUILTIN_TOOLS } from './capabilities.ts'

/**
 * Issues produced by {@link shallow_validate} on a mismatch. Each issue
 * names the path into the input that failed and a human-readable reason.
 * Modelled after Zod's issue shape so the harness can hand them directly
 * to foundry-core's `schema_violation` constructor.
 *
 * @example
 * const issues: readonly ValidationIssue[] = [
 *   { path: ['city'], message: 'missing required field "city"' },
 * ]
 */
export type ValidationIssue = {
  readonly path: readonly (string | number)[]
  readonly message: string
}

/**
 * Outcome of dispatching one `tool_use` event. Either the foundry-defined
 * tool ran and produced a stringified result to post back, or we recognised
 * the tool as built-in and deferred to the CLI, or the call failed. When
 * `is_error` is set and the cause was an input-schema mismatch, the
 * `validation_issues` field carries the structured rejection so the harness
 * can surface a `SchemaViolation` on retry exhaustion.
 *
 * @example
 * const r = await dispatch_tool(evt, tools, ctx, 3)
 * if (r.kind === 'foundry_result') stdin.write(encode_tool_result(r))
 */
type ToolDispatch =
  | {
      readonly kind: 'foundry_result'
      readonly tool_use_id: string
      readonly tool_name: string
      readonly content: string
      readonly is_error: boolean
      readonly validation_issues?: readonly ValidationIssue[]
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
    // Build a foundry-core SchemaViolation and embed it as the cause the CLI
    // sees (so the model gets a structured rejection it can read) while the
    // harness holds onto the structured `validation_issues` for the retry
    // ceiling — on exhaustion it surfaces the violation as the turn's
    // StepError, not a plain provider_error.
    const issues = validated.issues
    const violation = schema_violation({
      step_id: event.tool_name,
      phase: 'input_validation',
      schema_name: tool_schema_name(event.tool_name, tool.input_schema),
      issues,
    })
    return {
      kind: 'foundry_result',
      tool_use_id: event.tool_use_id,
      tool_name: event.tool_name,
      content: encode_validation_error(violation),
      is_error: true,
      validation_issues: issues,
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
      tool_name: event.tool_name,
      content: `error: tool "${event.tool_name}" threw: ${message}`,
      is_error: true,
    }
  }
  if (!run_result.ok) {
    return {
      kind: 'foundry_result',
      tool_use_id: event.tool_use_id,
      tool_name: event.tool_name,
      content: `error: tool "${event.tool_name}" returned ${run_result.error.kind}`,
      is_error: true,
    }
  }
  return {
    kind: 'foundry_result',
    tool_use_id: event.tool_use_id,
    tool_name: event.tool_name,
    content: stringify_tool_output(run_result.value),
    is_error: false,
  }
}

/**
 * Encode a {@link SchemaViolation} as a JSON string suitable for a CLI
 * `tool_result` content block. The model sees a structured payload it can
 * parse and correct; the harness can also round-trip the same string back
 * into an `issues` list on retry exhaustion.
 *
 * @example
 * const body = encode_validation_error(
 *   schema_violation({
 *     step_id: 'weather',
 *     phase: 'input_validation',
 *     schema_name: 'weather.input',
 *     issues: [{ path: ['city'], message: 'missing required field "city"' }],
 *   })
 * )
 */
const encode_validation_error = (violation: SchemaViolation): string =>
  JSON.stringify({
    kind: violation.kind,
    schema_name: violation.schema_name,
    issues: violation.issues,
  })

const tool_schema_name = (
  tool_name: string,
  schema: Readonly<Record<string, unknown>>
): string => {
  const declared = schema['title']
  if (typeof declared === 'string' && declared.length > 0) return declared
  return `${tool_name}.input`
}

const stringify_tool_output = (value: unknown): string => {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

type ValidationFailure = { ok: false; error: string; issues: readonly ValidationIssue[] }
type ValidationSuccess = { ok: true; value: unknown }
type ShallowValidation = ValidationSuccess | ValidationFailure

const validation_failure = (path: readonly (string | number)[], message: string): ValidationFailure => ({
  ok: false,
  error: message,
  issues: [{ path, message }],
})

const check_required_keys = (
  input: Record<string, unknown>,
  required: unknown
): ValidationFailure | undefined => {
  if (!Array.isArray(required)) return undefined
  for (const key of required) {
    if (typeof key !== 'string') continue
    if (!(key in input)) return validation_failure([key], `missing required field "${key}"`)
  }
  return undefined
}

const validate_object = (
  input: unknown,
  schema: Readonly<Record<string, unknown>>
): ValidationFailure | undefined => {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return validation_failure([], `expected object, got ${kind_name(input)}`)
  }
  return check_required_keys(input as Record<string, unknown>, schema['required'])
}

const validate_primitive = (expected: 'string' | 'number', input: unknown): ValidationFailure | undefined => {
  if (typeof input === expected) return undefined
  return validation_failure([], `expected ${expected}, got ${kind_name(input)}`)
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
 * On a mismatch the returned record carries both a human-readable `error`
 * string and a structured `issues` list. Callers that only want to log
 * use `error`; callers that want to forward the rejection as a
 * `SchemaViolation` use `issues` directly.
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
): ShallowValidation => {
  const expected_type = schema['type']
  const failure =
    expected_type === 'object'
      ? validate_object(input, schema)
      : expected_type === 'string' || expected_type === 'number'
        ? validate_primitive(expected_type, input)
        : undefined
  return failure ?? { ok: true, value: input }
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
type MalformedTracker = {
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

