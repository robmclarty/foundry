// Load-bearing types. Every other package depends on the shapes declared
// here. Changing them after alpha ripples out; the contract test pins
// variant counts and field counts so accidental growth fails CI.

import type { HarnessName, ProviderName, StepId } from './brands.ts'
import type { Result } from './result.ts'
import type { Schema } from './schema/schema.ts'

/**
 * Classifier for the three shapes a step can take: a `script` leaf (pure
 * user code), an `agent` leaf (a harness-backed LLM call), or a
 * `composite` (a node that runs children). The engine dispatches on this
 * discriminator and nothing else — no prototype chains, no classes.
 *
 * @example
 * const kind: StepKind = 'script'
 * if (kind === 'composite') {
 *   // descend into children
 * }
 */
export type StepKind = 'script' | 'agent' | 'composite'

/**
 * Every unit of work in a Foundry workflow is a Step. Steps are plain data
 * records with function-valued fields; they are not class instances.
 *
 * `run` uses method shorthand (not an arrow-typed property) so TypeScript
 * applies bivariant parameter checking to the input type. That lets a
 * `Step<string, number>` flow into a `Step<unknown, unknown>` slot (what
 * composites accept) without an `as Step<unknown, unknown>` cast at every
 * call site. `describe` stays as a property because its signature has no
 * generic parameters — nothing to widen.
 *
 * @example
 * const greet: Step<string, string> = {
 *   id: 'greet' as StepId,
 *   kind: 'script',
 *   input_schema: any_schema('in'),
 *   output_schema: any_schema('out'),
 *   describe: () => ({ id: 'greet', kind: 'script', config: {} }),
 *   run: async (name, _ctx) => ok(`hello, ${name}`),
 * }
 */
export type Step<I, O> = {
  readonly id: StepId
  readonly kind: StepKind
  readonly input_schema: Schema<I>
  readonly output_schema: Schema<O>
  readonly describe: () => StepDescriptor
  run(input: I, ctx: Context): Promise<Result<O>>
}

/**
 * Serializable form of a step. Round-tripping a workflow is
 * `describe → hydrate → describe` producing deep-equal descriptors; that
 * invariant is the whole reason composite recursion works.
 *
 * @example
 * const d: StepDescriptor = {
 *   id: 'plan',
 *   kind: 'script',
 *   config: { primitive: 'passthrough' },
 * }
 */
export type StepDescriptor = {
  readonly id: string
  readonly kind: StepKind
  readonly input_schema?: Readonly<Record<string, unknown>>
  readonly output_schema?: Readonly<Record<string, unknown>>
  readonly config: Readonly<Record<string, unknown>>
  readonly children?: readonly StepDescriptor[]
}

/**
 * Capability tokens. The set intentionally stays small in alpha; a harness
 * declares which capabilities it supports, an agent declares which it needs,
 * and the engine refuses to run mismatches.
 *
 * @example
 * const needs: ReadonlySet<Capability> = new Set(['tools', 'streaming'])
 */
export type Capability =
  | 'tools'
  | 'streaming'
  | 'system_prompt'
  | 'skills'
  | 'subagents'
  | 'mcp'
  | 'named_tools'
  | 'vision'

/**
 * Capability payload carried on an agent configuration — names resources
 * the harness must be able to surface (named skills, subagents, MCP
 * servers, specific tools). Empty arrays are equivalent to omitting the
 * field.
 *
 * @example
 * const req: CapabilityRequest = {
 *   skills: ['firecrawl'],
 *   named_tools: ['search'],
 * }
 */
export type CapabilityRequest = {
  readonly skills?: readonly string[]
  readonly subagents?: readonly string[]
  readonly mcp?: readonly string[]
  readonly named_tools?: readonly string[]
}

/**
 * Soft caps a step or workflow declares. The engine enforces limits at
 * every step boundary by asking `Budget.check()`; a blown budget fails the
 * step with a `BudgetExceeded` error.
 *
 * @example
 * const limit: BudgetLimit = { tokens: 20_000, usd: 0.5, wall_ms: 30_000 }
 */
export type BudgetLimit = {
  readonly tokens?: number
  readonly usd?: number
  readonly wall_ms?: number
}

/**
 * A dynamically-composed Tool the harness can call. Tools are plain data —
 * a name, a description, an input schema, and a `run` function the engine
 * invokes when the provider requests the tool.
 *
 * @example
 * const now_tool: Tool = {
 *   name: 'now',
 *   description: 'returns the current timestamp',
 *   input_schema: {},
 *   run: async (_input, _ctx) => ok(Date.now()),
 * }
 */
export type Tool = {
  readonly name: string
  readonly description: string
  readonly input_schema: Readonly<Record<string, unknown>>
  readonly run: (input: unknown, ctx: Context) => Promise<Result<unknown>>
}

/**
 * The full agent configuration — everything the harness needs to invoke an
 * LLM. Consumed by the `agent()` primitive; not typically built by hand.
 *
 * @example
 * const cfg: AgentConfig = {
 *   harness: harness_name('mock'),
 *   model: 'test-model',
 *   system: 'You are a summarizer.',
 *   input_schema: any_schema('in'),
 *   output_schema: any_schema('out'),
 * }
 */
export type AgentConfig = {
  readonly harness: HarnessName
  readonly model: string
  readonly system: string | ((input: unknown, ctx: Context) => string)
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
  // User-space input and output schemas (what the agent receives / returns).
  readonly input_schema: Schema<unknown>
  readonly output_schema: Schema<unknown>
}

/**
 * An agent step. Shares the `Step` shape but narrows `kind` to `'agent'`
 * and carries the harness/model configuration the engine forwards to the
 * harness at run time.
 *
 * @example
 * const summarize: Agent<string, string> = agent({
 *   id: 'summarize',
 *   harness: harness_name('mock'),
 *   model: 'test-model',
 *   system: 'You are a summarizer.',
 *   input_schema: any_schema('in'),
 *   output_schema: any_schema('out'),
 * })
 */
export type Agent<I, O> = Step<I, O> & {
  readonly kind: 'agent'
  readonly harness: HarnessName
  readonly model: string
  readonly system: string | ((input: I, ctx: Context) => string)
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}

/**
 * The configuration the harness receives at `execute` time. This is the
 * resolved, input-bound version of `AgentConfig`: `system` has been
 * materialized to a string, `input` is concrete.
 *
 * @example
 * const exec: AgentExecutionConfig = {
 *   agent_id: 'summarize',
 *   model: 'test-model',
 *   system: 'You are a summarizer.',
 *   input: 'hello world',
 * }
 */
export type AgentExecutionConfig = {
  readonly agent_id: string
  readonly model: string
  readonly system: string
  readonly input: unknown
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}

/**
 * What a harness returns from `execute`. `output` is the agent's final
 * value (unvalidated — the engine validates against the agent's output
 * schema); `usage` is optional accounting the harness may surface.
 *
 * @example
 * const out: AgentOutput = {
 *   output: 'SUMMARY: hello world',
 *   usage: { tokens: 42, wall_ms: 120 },
 * }
 */
export type AgentOutput = {
  readonly output: unknown
  readonly usage?: { readonly tokens?: number; readonly usd?: number; readonly wall_ms?: number }
}

/**
 * Events a Provider can emit. The variant set is capped at 8 — growing past
 * that cap fails {@link contract.test.ts}. Keep new signals inside existing
 * variants (e.g. widen `message_delta.payload`) rather than adding shapes.
 *
 * @example
 * const delta: ProviderEvent = { type: 'content_block_delta', text: 'hi' }
 * if (delta.type === 'content_block_delta') {
 *   console.log(delta.text)
 * }
 */
export type ProviderEvent =
  | { readonly type: 'message_start'; readonly payload?: Readonly<Record<string, unknown>> }
  | { readonly type: 'content_block_delta'; readonly text: string }
  | { readonly type: 'message_delta'; readonly payload?: Readonly<Record<string, unknown>> }
  | { readonly type: 'message_stop'; readonly reason?: string }
  | {
      readonly type: 'tool_use'
      readonly tool_name: string
      readonly tool_input: unknown
      readonly tool_use_id: string
    }
  | { readonly type: 'tool_result'; readonly tool_use_id: string; readonly result: unknown }
  | { readonly type: 'usage'; readonly tokens?: number; readonly usd?: number }
  | { readonly type: 'error'; readonly message: string; readonly cause?: unknown }

/**
 * Fields of an InvokeRequest. Capped at 6 — the contract test pins this.
 * A Provider's `invoke` takes exactly this shape; anything more belongs
 * inside the existing fields.
 *
 * @example
 * const req: InvokeRequest = {
 *   model: 'test-model',
 *   system: 'You are a summarizer.',
 *   input: 'hello world',
 * }
 */
export type InvokeRequest = {
  readonly model: string
  readonly system: string
  readonly input: unknown
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}

/**
 * Low-level wire-layer interface: takes an `InvokeRequest`, yields a
 * stream of `ProviderEvent`s. Harnesses wrap a Provider to turn that
 * stream into an `AgentOutput` plus `ctx.emit` side effects.
 *
 * @example
 * const p: Provider = {
 *   name: provider_name('fake'),
 *   capabilities: new Set(['streaming']),
 *   invoke: async function* () {
 *     yield { type: 'message_start' }
 *     yield { type: 'content_block_delta', text: 'ok' }
 *     yield { type: 'message_stop' }
 *   },
 * }
 */
export type Provider = {
  readonly name: ProviderName
  readonly capabilities: ReadonlySet<Capability>
  readonly invoke: (req: InvokeRequest) => AsyncIterable<ProviderEvent>
}

/**
 * High-level step-execution interface. A harness resolves a capability
 * set, drives a Provider (or a subprocess, or an HTTP transport), and
 * returns `AgentOutput` as a `Result`. The engine never talks to a
 * Provider directly; it goes through a Harness.
 *
 * @example
 * const h: Harness = {
 *   name: harness_name('mock'),
 *   capabilities: new Set(['streaming']),
 *   execute: async (_cfg, _ctx) => ok({ output: 'hello' }),
 * }
 */
export type Harness = {
  readonly name: HarnessName
  readonly capabilities: ReadonlySet<Capability>
  readonly execute: (config: AgentExecutionConfig, ctx: Context) => Promise<Result<AgentOutput>>
}

/**
 * Engine-emitted events seen by `ctx.emit`. Not provider events — the
 * `provider` variant nests a `ProviderEvent` so consumers can flatten the
 * full stream with a single switch.
 *
 * @example
 * ctx.emit({
 *   type: 'step_start',
 *   step_id: 'plan',
 *   kind: 'script',
 *   ts: Date.now(),
 * })
 */
export type EngineEvent =
  | {
      readonly type: 'step_start'
      readonly step_id: string
      readonly kind: StepKind
      readonly ts: number
    }
  | {
      readonly type: 'step_end'
      readonly step_id: string
      readonly kind: StepKind
      readonly ts: number
      readonly duration_ms: number
    }
  | {
      readonly type: 'step_error'
      readonly step_id: string
      readonly kind: StepKind
      readonly ts: number
      readonly error_kind: string
    }
  | {
      readonly type: 'step_progress'
      readonly step_id: string
      readonly ts: number
      readonly payload: Readonly<Record<string, unknown>>
    }
  | {
      readonly type: 'provider'
      readonly step_id: string
      readonly ts: number
      readonly event: ProviderEvent
    }

/**
 * Log levels. Five shipped; no custom levels, no "critical," no "fatal."
 * (A fatal failure is an error plus process exit, handled at the top
 * level.)
 *
 * @example
 * const level: LogLevel = 'warn'
 * ctx.logger.log(level, 'budget approaching limit')
 */
export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error'

/**
 * Structured logger. `log` emits one entry; `child` returns a logger
 * whose id is prefixed with the given id (so composites can produce
 * `root.plan.refine` naturally).
 *
 * @example
 * const root = make_logger('root')
 * const child = root.child('plan')
 * child.log('info', 'planning started')
 */
export type Logger = {
  readonly id: string
  readonly log: (level: LogLevel, message: string, extras?: Readonly<Record<string, unknown>>) => void
  readonly child: (id: string) => Logger
}

/**
 * Live usage counters for the Budget object. Mutated in place by
 * `budget.record`; declared mutable deliberately so hot-path harnesses can
 * accumulate usage without allocating.
 *
 * @example
 * const used: BudgetUsage = { tokens: 0, usd: 0, wall_ms: 0 }
 * used.tokens += 42
 */
export type BudgetUsage = {
  tokens: number
  usd: number
  wall_ms: number
}


/**
 * Run-scoped accounting object. `record` increments `used`; `check` returns
 * whether `used` still fits `limit`; `child` returns a sub-budget bounded
 * by the parent's limits (so child budgets cannot escape the parent cap).
 *
 * @example
 * const b = make_budget({ tokens: 1000 })
 * b.record({ tokens: 100 })
 * const child = b.child({ tokens: 500 })
 */
export type Budget = {
  readonly limit: BudgetLimit
  readonly used: BudgetUsage
  readonly record: (delta: Partial<BudgetUsage>) => void
  readonly check: () => { readonly ok: true } | { readonly ok: false; readonly reason: string }
  readonly child: (sub_limit?: BudgetLimit) => Budget
}

/**
 * Minimal git interface the engine uses for checkpointing. A real host
 * implementation shells out to `git`; the mock harness ships an in-memory
 * stand-in for tests.
 *
 * @example
 * const git: GitInterface = make_memory_git()
 * const r = await git.tag('v1', 'release one')
 * if (!r.ok) console.error(r.error)
 */
export type GitInterface = {
  readonly tag: (id: string, message?: string) => Promise<Result<void>>
  readonly is_clean: () => Promise<Result<boolean>>
  readonly head: () => Promise<Result<string>>
  readonly reset_hard: (ref: string) => Promise<Result<void>>
}

/**
 * Run-scoped state. Passed explicitly; the engine scopes a child Context
 * per step boundary, so there is no implicit global state anywhere.
 *
 * @example
 * const ctx: Context = make_context({
 *   harnesses: [make_mock_harness({ responses: [] })],
 * })
 * const result = await run(workflow, input, ctx)
 */
export type Context = {
  readonly logger: Logger
  readonly budget: Budget
  readonly harnesses: ReadonlyMap<HarnessName, Harness>
  readonly providers: ReadonlyMap<ProviderName, Provider>
  readonly cwd: string
  readonly git: GitInterface
  readonly abort: AbortSignal
  readonly emit: (event: EngineEvent) => void
  readonly extensions: Record<string, unknown>
}
