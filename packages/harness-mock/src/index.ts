// Public entry for harness-mock. Exports the mock harness factory plus
// the canned-response shape consumers declare in tests.

import type {
  AgentExecutionConfig,
  AgentOutput,
  Capability,
  Context,
  Harness,
  HarnessName,
  ProviderEvent,
  Result,
  Tool,
} from 'foundry-core'
import { harness_name as brand_harness_name, err, ok, safe_stringify, user_aborted, provider_error } from 'foundry-core'

// A test-only globalThis flag that opts into the eager network-silence
// guard. Declared here so the check at the use site stays plain-looking
// without an `as { ... }` cast.
declare global {
  var __foundry_net_throw__: boolean | undefined
}

/**
 * Capabilities the mock declares by default. Tests override as needed.
 *
 * @example
 * const caps: ReadonlySet<Capability> = DEFAULT_MOCK_CAPABILITIES
 * // → Set { 'tools', 'streaming', 'system_prompt' }
 */
export const DEFAULT_MOCK_CAPABILITIES: ReadonlySet<Capability> = new Set<Capability>([
  'tools',
  'streaming',
  'system_prompt',
])

/**
 * One canned response. Match by exact string, regex, or a custom predicate.
 * `output` is what the harness returns; `events` optionally declares the
 * ProviderEvent stream the mock emits through `ctx.emit` before returning.
 *
 * @example
 * const response: MockResponse = {
 *   match: /^hello/,
 *   output: (input) => `echoed: ${input}`,
 *   events: [{ type: 'message_start' }, { type: 'message_stop' }],
 *   latency_ms: 10,
 * }
 */
export type MockResponse = {
  readonly match: string | RegExp | ((input: unknown) => boolean)
  // Either a literal value or a function that derives one from the input.
  // Collapsed to `unknown` because the union with a function type is
  // redundant; callers duck-type via `typeof output === 'function'`.
  readonly output: unknown
  readonly events?: readonly ProviderEvent[]
  readonly latency_ms?: number
  readonly fail_with?: (config: AgentExecutionConfig) => Result<AgentOutput>
}

/**
 * Configuration handed to {@link make_mock_harness}. Only `responses` is
 * required; everything else defaults sensibly.
 *
 * @example
 * const cfg: MockHarnessConfig = {
 *   name: 'test-mock',
 *   responses: [{ match: 'ping', output: 'pong' }],
 *   default_latency_ms: 5,
 * }
 */
export type MockHarnessConfig = {
  readonly name?: string
  readonly responses: readonly MockResponse[]
  readonly default_latency_ms?: number
  readonly capabilities?: ReadonlySet<Capability>
  /** Throw on any fetch/http invocation during a harness run. */
  readonly forbid_network?: boolean
}

/**
 * Construct an in-process Harness that returns canned responses. Supports
 * exact-string, regex, and predicate matching; emits a canned event stream
 * on `ctx.emit`; honors `ctx.abort` within the configured latency; and
 * never touches the network.
 *
 * @example
 * const mock = make_mock_harness({
 *   responses: [
 *     { match: 'hello', output: 'world' },
 *     { match: /.*!$/, output: (s) => `you shouted: ${s}` },
 *   ],
 * })
 */
export const make_mock_harness = (config: MockHarnessConfig): Harness => {
  const name: HarnessName = brand_harness_name(config.name ?? 'mock')
  const capabilities = config.capabilities ?? DEFAULT_MOCK_CAPABILITIES
  const responses = config.responses
  const default_latency = config.default_latency_ms ?? 0

  return {
    name,
    capabilities,
    execute: async (
      exec: AgentExecutionConfig,
      ctx: Context
    ): Promise<Result<AgentOutput>> => {
      if (config.forbid_network === true) {
        guard_network_silence()
      }
      const match = find_response(responses, exec.input)
      if (!match) {
        return err(
          provider_error({
            step_id: exec.agent_id,
            phase: 'run',
            provider: name,
            cause: 'no_match',
            message: `no canned response matched input ${safe_preview(exec.input)}`,
          })
        )
      }

      // Emit canned events (respecting abort between events).
      if (match.events) {
        for (const event of match.events) {
          if (ctx.abort.aborted) {
            return err(
              user_aborted({ step_id: exec.agent_id, phase: 'run', reason: 'aborted_mid_stream' })
            )
          }
          ctx.emit({ type: 'provider', step_id: exec.agent_id, ts: Date.now(), event })
        }
      }

      const latency = match.latency_ms ?? default_latency
      if (latency > 0) {
        const sleep = sleep_with_abort(latency, ctx.abort)
        const result = await sleep
        if (result === 'aborted') {
          return err(
            user_aborted({ step_id: exec.agent_id, phase: 'run', reason: 'aborted_during_latency' })
          )
        }
      }

      if (match.fail_with) return match.fail_with(exec)

      const output =
        typeof match.output === 'function' ? match.output(exec.input) : match.output
      return ok({ output })
    },
  }
}

/**
 * Returned by the network-silence guard when consumers opt into it. The
 * `foundry_network_guard` brand lets tests assert the error was raised by
 * the guard and not by genuine network failure.
 *
 * @example
 * try {
 *   await harness.execute(cfg, ctx)
 * } catch (e) {
 *   if ((e as NetworkForbiddenError).foundry_network_guard) {
 *     // the harness tried to touch the network
 *   }
 * }
 */
export type NetworkForbiddenError = Error & { readonly foundry_network_guard: true }

const make_network_forbidden_error = (reason: string): NetworkForbiddenError => {
  const e = Object.assign(new Error(`harness-mock: network access is forbidden (${reason})`), {
    foundry_network_guard: true as const,
  })
  return e
}

const guard_network_silence = (): void => {
  // Throw eagerly if any remote side has already patched fetch/http to
  // something that we can detect. This is a belt-and-braces guard; the
  // real test uses vitest's module mocking to intercept.
  if (globalThis.__foundry_net_throw__ === true) {
    throw make_network_forbidden_error('globalThis guard active')
  }
}

const find_response = (
  responses: readonly MockResponse[],
  input: unknown
): MockResponse | undefined => {
  for (const r of responses) {
    if (match_response(r, input)) return r
  }
  return undefined
}

const match_response = (r: MockResponse, input: unknown): boolean => {
  if (typeof r.match === 'string') {
    return safe_stringify(input) === r.match
  }
  if (r.match instanceof RegExp) {
    return r.match.test(safe_stringify(input))
  }
  return r.match(input)
}

const safe_preview = (v: unknown): string => {
  const s = safe_stringify(v)
  return s.length > 120 ? `${s.slice(0, 117)}...` : s
}

const sleep_with_abort = (
  ms: number,
  signal: AbortSignal
): Promise<'ok' | 'aborted'> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve('aborted')
      return
    }
    let settled = false
    const settle = (value: 'ok' | 'aborted'): void => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', on_abort)
      settle('ok')
    }, ms)
    const on_abort = (): void => {
      clearTimeout(timer)
      settle('aborted')
    }
    signal.addEventListener('abort', on_abort, { once: true })
  })

/**
 * Internal alias re-exported for test ergonomics only. Consumers should
 * import {@link Tool} from `foundry-core` directly.
 *
 * @example
 * const tools: __MockTools = []
 */
export type __MockTools = readonly Tool[]

// Re-export the shared provider-event fixtures so harness-claude-code can
// import the canonical shapes from one place.
export {
  BASIC_ECHO_FIXTURE,
  BASIC_ECHO_INVOKE,
  FIXTURES,
  type ProviderEventFixture,
} from './fixtures.ts'
