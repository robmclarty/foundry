// Claude Code harness factory. Wraps `claude --print` via a spawn factory
// and exposes the resulting subprocess as a `Harness`.
//
// The execute path:
//   1. Resolve the capability set, bail out with `harness_unavailable` on
//      a missing one before touching the subprocess.
//   2. Build the CLI invocation from the execution config.
//   3. Spawn via the injected factory (default or test stub), register the
//      child, wire abort signals.
//   4. Write the prompt (raw or stream-json depending on tool mode).
//   5. Stream stdout through the parser, emitting ProviderEvents, running
//      the tool loop, and enforcing the per-agent budget.
//   6. Wait for exit; on failure surface the appropriate typed error.
//
// The file is long because it sequences the real-world failure surface.
// Each concern is factored into a small helper; the main loop is linear
// so a reader can follow the control flow top-to-bottom.

import type {
  AgentExecutionConfig,
  AgentOutput,
  Capability,
  Context,
  EngineEvent,
  Harness,
  HarnessName,
  ProviderEvent,
  Result,
  Tool,
} from 'foundry-core'
import {
  budget_exceeded,
  err,
  harness_name,
  harness_unavailable,
  ok,
  provider_error,
  schema_violation,
  timeout,
  user_aborted,
} from 'foundry-core'

import {
  CLAUDE_CODE_CAPABILITIES,
  build_claude_invocation,
  first_missing_capability,
} from './capabilities.ts'
import {
  AUTH_FAILURE_SIGNATURES,
  MISSING_CLI_MESSAGE,
  NOT_LOGGED_IN_MESSAGE,
  is_auth_failure,
  is_missing_cli,
} from './error-detect.ts'
import {
  decode_line,
  drain_line_buffer,
  extract_result_text,
  feed_chunk,
  make_line_buffer,
} from './stream-parser.ts'
import {
  default_spawn_claude,
  escalate_termination,
  make_process_registry,
  type ClaudeProcess,
  type ProcessRegistry,
  type SpawnFn,
} from './subprocess.ts'
import {
  dispatch_tool,
  encode_tool_result_message,
  encode_user_message,
  make_malformed_tracker,
  type ValidationIssue,
} from './tool-loop.ts'

const DEFAULT_STARTUP_TIMEOUT_MS = 15_000
const DEFAULT_STALL_TIMEOUT_MS = 60_000
const DEFAULT_SIGKILL_GRACE_MS = 5_000
const DEFAULT_MALFORMED_TOOL_CEILING = 3
const WATCHDOG_TICK_MS = 100

/**
 * Name under which the Claude Code harness registers itself. Use this when
 * building an agent that runs against the live CLI.
 *
 * @example
 * const a = agent({ id: 'plan', harness: CLAUDE_CODE_HARNESS_NAME, model: 'claude-haiku-4-5-20251001', system: '...' })
 */
export const CLAUDE_CODE_HARNESS_NAME: HarnessName = harness_name('claude-code')

/**
 * Knobs exposed on {@link make_claude_code_harness}. All have production-
 * safe defaults; tests override the spawn factory and the timeouts to
 * exercise the corner cases without a live CLI.
 *
 * @example
 * const h = make_claude_code_harness({
 *   spawn_fn: fake_spawn,
 *   startup_timeout_ms: 50,
 * })
 */
export type ClaudeCodeHarnessOptions = {
  readonly name?: string
  readonly spawn_fn?: SpawnFn
  readonly binary?: string
  readonly startup_timeout_ms?: number
  readonly stall_timeout_ms?: number
  readonly sigkill_grace_ms?: number
  readonly malformed_tool_ceiling?: number
  /** Override capability set; defaults to {@link CLAUDE_CODE_CAPABILITIES}. */
  readonly capabilities?: ReadonlySet<Capability>
}

/**
 * Build a Claude Code harness. Returns a value that satisfies foundry-core's
 * `Harness` contract; the engine resolves it by name from `ctx.harnesses`.
 *
 * @example
 * const harness = make_claude_code_harness()
 * const ctx = make_context({ harnesses: [harness] })
 * const r = await run(workflow, 'hello', ctx)
 */
export const make_claude_code_harness = (options: ClaudeCodeHarnessOptions = {}): Harness => {
  const name = harness_name(options.name ?? 'claude-code')
  const capabilities = options.capabilities ?? CLAUDE_CODE_CAPABILITIES
  const spawn_fn = options.spawn_fn ?? default_spawn_claude
  const binary = options.binary ?? 'claude'
  const startup_timeout_ms = options.startup_timeout_ms ?? DEFAULT_STARTUP_TIMEOUT_MS
  const stall_timeout_ms = options.stall_timeout_ms ?? DEFAULT_STALL_TIMEOUT_MS
  const sigkill_grace_ms = options.sigkill_grace_ms ?? DEFAULT_SIGKILL_GRACE_MS
  const malformed_tool_ceiling =
    options.malformed_tool_ceiling ?? DEFAULT_MALFORMED_TOOL_CEILING
  const registry = make_process_registry()

  const deps: HarnessDeps = {
    name,
    capabilities,
    spawn_fn,
    binary,
    startup_timeout_ms,
    stall_timeout_ms,
    sigkill_grace_ms,
    malformed_tool_ceiling,
    registry,
  }

  return {
    name,
    capabilities,
    execute: (exec, ctx) => run_turn(exec, ctx, deps),
  }
}

type HarnessDeps = {
  readonly name: HarnessName
  readonly capabilities: ReadonlySet<Capability>
  readonly spawn_fn: SpawnFn
  readonly binary: string
  readonly startup_timeout_ms: number
  readonly stall_timeout_ms: number
  readonly sigkill_grace_ms: number
  readonly malformed_tool_ceiling: number
  readonly registry: ProcessRegistry
}

const run_turn = async (
  exec: AgentExecutionConfig,
  ctx: Context,
  deps: HarnessDeps
): Promise<Result<AgentOutput>> => {
  const missing_cap = first_missing_capability(exec, deps.capabilities)
  if (missing_cap) {
    return err(
      harness_unavailable({
        step_id: exec.agent_id,
        phase: 'harness_resolution',
        harness: deps.name,
        reason: `harness "${deps.name}" does not support capability "${missing_cap}"`,
      })
    )
  }

  const { argv, uses_stream_input } = build_claude_invocation(exec)

  // Spawn the subprocess. Spawn itself can fail synchronously in some
  // runtimes; catch that and surface missing-CLI if the cause matches.
  let proc: ClaudeProcess
  try {
    proc = deps.spawn_fn({ argv, cwd: ctx.cwd, binary: deps.binary })
  } catch (cause) {
    if (is_missing_cli(cause)) {
      return err(
        harness_unavailable({
          step_id: exec.agent_id,
          phase: 'run',
          harness: deps.name,
          reason: MISSING_CLI_MESSAGE,
        })
      )
    }
    return err(
      provider_error({
        step_id: exec.agent_id,
        phase: 'run',
        provider: deps.name,
        cause,
        message: `failed to spawn claude CLI: ${message_of(cause)}`,
      })
    )
  }
  deps.registry.add(proc)

  const abort_listener = (): void => {
    void escalate_termination(proc, deps.sigkill_grace_ms)
  }
  if (ctx.abort.aborted) abort_listener()
  else ctx.abort.addEventListener('abort', abort_listener, { once: true })

  const stderr_chunks: string[] = []
  proc.stderr.on('data', (chunk: Buffer | string) => {
    stderr_chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'))
  })

  try {
    const prompt_write = write_prompt(proc, exec.input, uses_stream_input)
    if (!prompt_write.ok) {
      return err(
        provider_error({
          step_id: exec.agent_id,
          phase: 'run',
          provider: deps.name,
          cause: prompt_write.error,
          message: `stdin write failed: ${message_of(prompt_write.error)}`,
        })
      )
    }

    const outcome = await consume_stream({ proc, ctx, exec, deps, uses_stream_input })
    if (uses_stream_input) {
      try {
        proc.stdin.end()
      } catch {
        // The process may have already exited; that's fine.
      }
    }

    // If the subprocess produced no output at all, look at stderr for a
    // recognised auth-failure signature.
    if (outcome.final_text === undefined && outcome.events.length === 0) {
      const stderr_text = stderr_chunks.join('')
      if (is_auth_failure(stderr_text)) {
        return err(
          harness_unavailable({
            step_id: exec.agent_id,
            phase: 'run',
            harness: deps.name,
            reason: NOT_LOGGED_IN_MESSAGE,
          })
        )
      }
    }

    return outcome.result
  } finally {
    ctx.abort.removeEventListener('abort', abort_listener)
    deps.registry.remove(proc)
  }
}

const write_prompt = (
  proc: ClaudeProcess,
  input: unknown,
  uses_stream_input: boolean
): { ok: true } | { ok: false; error: unknown } => {
  try {
    if (uses_stream_input) {
      proc.stdin.write(`${encode_user_message(prompt_of(input))}\n`)
    } else {
      proc.stdin.end(prompt_of(input))
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, error }
  }
}

type StreamContext = {
  readonly proc: ClaudeProcess
  readonly ctx: Context
  readonly exec: AgentExecutionConfig
  readonly deps: HarnessDeps
  readonly uses_stream_input: boolean
}

type StreamOutcome = {
  readonly result: Result<AgentOutput>
  readonly events: readonly ProviderEvent[]
  readonly final_text: string | undefined
}

// Main streaming loop. Pulled out of run_turn so the helper signatures
// stay legible. Handles startup + stall timeouts, ProviderEvent emission,
// tool dispatch, and budget enforcement.
const consume_stream = async (sc: StreamContext): Promise<StreamOutcome> => {
  const { proc, ctx, exec, deps, uses_stream_input } = sc
  const buffer = make_line_buffer()
  const events: ProviderEvent[] = []
  const tools: readonly Tool[] = exec.tools ?? []
  const malformed = make_malformed_tracker(deps.malformed_tool_ceiling)

  const state: StreamState = {
    final_text: undefined,
    fatal_reason: undefined,
    fatal_validation: undefined,
    saw_first_chunk: false,
    last_activity: Date.now(),
    aborted_by_budget: false,
    aborted_by_timeout: undefined,
  }

  const watchdog = arm_watchdog(proc, state, deps)
  const emit_provider = (event: ProviderEvent): void => {
    events.push(event)
    ctx.emit({
      type: 'provider',
      step_id: exec.agent_id,
      ts: Date.now(),
      event,
    } satisfies EngineEvent)
  }

  const handle_line = async (line: string): Promise<void> => {
    const decoded = decode_line(line)
    if (decoded.kind === 'drop') return
    if (decoded.kind === 'fatal') {
      state.fatal_reason = `malformed stream-json: ${decoded.reason} (raw: ${decoded.raw})`
      safe_kill(proc, 'SIGTERM')
      return
    }
    for (const event of decoded.events) {
      emit_provider(event)
      if (event.type === 'usage') {
        record_usage(ctx, event)
        if (!ctx.budget.check().ok) {
          state.aborted_by_budget = true
          safe_kill(proc, 'SIGTERM')
          return
        }
      }
      if (event.type === 'tool_use' && uses_stream_input) {
        const stop = await handle_tool_use(event, tools, ctx, proc, malformed, state)
        if (stop) return
      }
    }
    const text = extract_result_text(decoded.raw)
    if (text !== undefined) state.final_text = text
  }

  try {
    for await (const chunk of proc.stdout as AsyncIterable<Buffer | string>) {
      state.saw_first_chunk = true
      state.last_activity = Date.now()
      const lines = feed_chunk(buffer, chunk)
      for (const line of lines) {
        await handle_line(line)
        if (state.fatal_reason || state.aborted_by_budget || state.aborted_by_timeout) break
      }
      if (state.fatal_reason || state.aborted_by_budget || state.aborted_by_timeout) break
    }
    const trailing = drain_line_buffer(buffer)
    if (
      trailing &&
      !state.fatal_reason &&
      !state.aborted_by_budget &&
      !state.aborted_by_timeout
    ) {
      await handle_line(trailing)
    }
  } finally {
    clearInterval(watchdog)
  }

  const exit = await proc.exited
  return classify_outcome({ events, state, exit, ctx, exec, deps })
}

type StreamState = {
  final_text: string | undefined
  fatal_reason: string | undefined
  fatal_validation:
    | {
        readonly tool_name: string
        readonly schema_name: string
        readonly issues: readonly ValidationIssue[]
      }
    | undefined
  saw_first_chunk: boolean
  last_activity: number
  aborted_by_budget: boolean
  aborted_by_timeout: 'startup' | 'stall' | undefined
}

const arm_watchdog = (
  proc: ClaudeProcess,
  state: StreamState,
  deps: HarnessDeps
): ReturnType<typeof setInterval> => {
  const watchdog = setInterval(() => {
    const now = Date.now()
    if (!state.saw_first_chunk && now - state.last_activity > deps.startup_timeout_ms) {
      state.aborted_by_timeout = 'startup'
      safe_kill(proc, 'SIGTERM')
      clearInterval(watchdog)
      return
    }
    if (state.saw_first_chunk && now - state.last_activity > deps.stall_timeout_ms) {
      state.aborted_by_timeout = 'stall'
      safe_kill(proc, 'SIGTERM')
      clearInterval(watchdog)
    }
  }, WATCHDOG_TICK_MS)
  const maybe_unref = watchdog as unknown as { unref?: () => void }
  if (typeof maybe_unref.unref === 'function') maybe_unref.unref()
  return watchdog
}

const handle_tool_use = async (
  event: Extract<ProviderEvent, { type: 'tool_use' }>,
  tools: readonly Tool[],
  ctx: Context,
  proc: ClaudeProcess,
  malformed: ReturnType<typeof make_malformed_tracker>,
  state: StreamState
): Promise<boolean> => {
  const dispatch = await dispatch_tool(event, tools, ctx)
  if (dispatch.kind === 'fatal') {
    state.fatal_reason = dispatch.reason
    safe_kill(proc, 'SIGTERM')
    return true
  }
  if (dispatch.kind === 'builtin') return false
  if (dispatch.is_error) {
    malformed.record_failure(event.tool_name)
    if (dispatch.validation_issues && dispatch.validation_issues.length > 0) {
      // Remember the most recent schema rejection so if the retry ceiling is
      // reached we can surface a SchemaViolation rather than a plain
      // provider_error.
      state.fatal_validation = {
        tool_name: event.tool_name,
        schema_name: `${event.tool_name}.input`,
        issues: dispatch.validation_issues,
      }
    }
    if (malformed.exhausted(event.tool_name)) {
      state.fatal_reason = `tool "${event.tool_name}" rejected arguments ${malformed.failures(
        event.tool_name
      )} times; giving up`
      safe_kill(proc, 'SIGTERM')
      return true
    }
  } else {
    malformed.record_success(event.tool_name)
    state.fatal_validation = undefined
  }
  try {
    proc.stdin.write(
      `${encode_tool_result_message(dispatch.tool_use_id, dispatch.content, dispatch.is_error)}\n`
    )
  } catch (cause) {
    state.fatal_reason = `stdin write failed mid-stream: ${message_of(cause)}`
    safe_kill(proc, 'SIGTERM')
    return true
  }
  return false
}

type ClassifyInput = {
  readonly events: readonly ProviderEvent[]
  readonly state: StreamState
  readonly exit: { readonly code: number | null; readonly signal: NodeJS.Signals | null }
  readonly ctx: Context
  readonly exec: AgentExecutionConfig
  readonly deps: HarnessDeps
}

const classify_outcome = (ci: ClassifyInput): StreamOutcome => {
  const { events, state, exit, ctx, exec, deps } = ci
  const base = { events, final_text: state.final_text }

  if (state.aborted_by_budget) {
    return {
      ...base,
      result: err(
        budget_exceeded({
          step_id: exec.agent_id,
          phase: 'run',
          limit: ctx.budget.limit,
          used: ctx.budget.used,
        })
      ),
    }
  }
  if (ctx.abort.aborted) {
    return {
      ...base,
      result: err(
        user_aborted({ step_id: exec.agent_id, phase: 'run', reason: 'ctx.abort' })
      ),
    }
  }
  if (state.aborted_by_timeout === 'startup') {
    return {
      ...base,
      result: err(
        timeout({
          step_id: exec.agent_id,
          phase: 'run',
          timeout_ms: deps.startup_timeout_ms,
        })
      ),
    }
  }
  if (state.aborted_by_timeout === 'stall') {
    return {
      ...base,
      result: err(
        timeout({
          step_id: exec.agent_id,
          phase: 'run',
          timeout_ms: deps.stall_timeout_ms,
        })
      ),
    }
  }
  if (state.fatal_reason) {
    // When the fatal reason was repeated tool-input mismatches, surface a
    // SchemaViolation so callers can pattern-match on `kind === 'schema_violation'`
    // and know the model could not satisfy a tool's input schema.
    if (state.fatal_validation) {
      return {
        ...base,
        result: err(
          schema_violation({
            step_id: exec.agent_id,
            phase: 'run',
            schema_name: state.fatal_validation.schema_name,
            issues: state.fatal_validation.issues,
          })
        ),
      }
    }
    return {
      ...base,
      result: err(
        provider_error({
          step_id: exec.agent_id,
          phase: 'run',
          provider: deps.name,
          cause: state.fatal_reason,
          message: state.fatal_reason,
        })
      ),
    }
  }
  if (exit.code !== 0) {
    return {
      ...base,
      result: err(
        provider_error({
          step_id: exec.agent_id,
          phase: 'run',
          provider: deps.name,
          cause: { code: exit.code, signal: exit.signal },
          message: `claude CLI exited abnormally (code=${exit.code}, signal=${exit.signal ?? 'none'})`,
        })
      ),
    }
  }
  const output = state.final_text ?? reconstruct_from_deltas(events)
  return { ...base, result: ok({ output }) }
}

const record_usage = (ctx: Context, event: Extract<ProviderEvent, { type: 'usage' }>): void => {
  ctx.budget.record({
    ...(event.tokens !== undefined ? { tokens: event.tokens } : {}),
    ...(event.usd !== undefined ? { usd: event.usd } : {}),
  })
}

const prompt_of = (input: unknown): string => {
  if (typeof input === 'string') return input
  try {
    return JSON.stringify(input) ?? String(input)
  } catch {
    return String(input)
  }
}

const reconstruct_from_deltas = (events: readonly ProviderEvent[]): string => {
  const parts: string[] = []
  for (const event of events) {
    if (event.type === 'content_block_delta') parts.push(event.text)
  }
  return parts.join('')
}

const message_of = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause)

const safe_kill = (proc: ClaudeProcess, signal: NodeJS.Signals): void => {
  try {
    proc.kill(signal)
  } catch {
    // Best-effort; if the process already exited the kill is a no-op.
  }
}

/**
 * Re-exported for the README example and for any caller who wants to see
 * the auth-failure signatures the harness matches. The constants are
 * stable across the alpha.
 *
 * @example
 * for (const sig of AUTH_FAILURE_SIGNATURES) console.log(sig)
 */
export { AUTH_FAILURE_SIGNATURES }
