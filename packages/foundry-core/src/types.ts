// Load-bearing types. Every other package depends on the shapes declared
// here. Changing them after alpha ripples out; the contract test pins
// variant counts and field counts so accidental growth fails CI.

import type { HarnessName, ProviderName, StepId } from './brands.ts'
import type { Result } from './result.ts'
import type { Schema } from './schema/schema.ts'

/** A step is either a script leaf, an agent leaf, or a composite. */
export type StepKind = 'script' | 'agent' | 'composite'

/**
 * Every unit of work in a Foundry workflow is a Step. Steps are plain data
 * records with function-valued fields; they are not class instances.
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
  readonly run: (input: I, ctx: Context) => Promise<Result<O>>
}

/**
 * Serializable form of a step. Round-tripping a workflow is
 * `describe → hydrate → describe` producing deep-equal descriptors; that
 * invariant is the whole reason composite recursion works.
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

export type CapabilityRequest = {
  readonly skills?: readonly string[]
  readonly subagents?: readonly string[]
  readonly mcp?: readonly string[]
  readonly named_tools?: readonly string[]
}

export type BudgetLimit = {
  readonly tokens?: number
  readonly usd?: number
  readonly wall_ms?: number
}

/** A dynamically-composed Tool the harness can call. */
export type Tool = {
  readonly name: string
  readonly description: string
  readonly input_schema: Readonly<Record<string, unknown>>
  readonly run: (input: unknown, ctx: Context) => Promise<Result<unknown>>
}

/** The full agent configuration (everything the harness needs to invoke). */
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

/** Agent steps carry the agent configuration alongside the base Step shape. */
export type Agent<I, O> = Step<I, O> & {
  readonly kind: 'agent'
  readonly harness: HarnessName
  readonly model: string
  readonly system: string | ((input: I, ctx: Context) => string)
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}

/** The configuration the harness receives at `execute` time. */
export type AgentExecutionConfig = {
  readonly agent_id: string
  readonly model: string
  readonly system: string
  readonly input: unknown
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}

export type AgentOutput = {
  readonly output: unknown
  readonly usage?: { readonly tokens?: number; readonly usd?: number; readonly wall_ms?: number }
}

/**
 * Events a Provider can emit. The variant set is capped at 8 — growing past
 * that cap fails {@link contract.test.ts}. Keep new signals inside existing
 * variants (e.g. widen `message_delta.payload`) rather than adding shapes.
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

/** Fields of an InvokeRequest. Capped at 6 — the contract test pins this. */
export type InvokeRequest = {
  readonly model: string
  readonly system: string
  readonly input: unknown
  readonly tools?: readonly Tool[]
  readonly capabilities?: CapabilityRequest
  readonly budget?: BudgetLimit
}

export type Provider = {
  readonly name: ProviderName
  readonly capabilities: ReadonlySet<Capability>
  readonly invoke: (req: InvokeRequest) => AsyncIterable<ProviderEvent>
}

export type Harness = {
  readonly name: HarnessName
  readonly capabilities: ReadonlySet<Capability>
  readonly execute: (config: AgentExecutionConfig, ctx: Context) => Promise<Result<AgentOutput>>
}

/** Engine-emitted events seen by `ctx.emit`. Not provider events. */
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

/** Log levels. Four, as declared in taste. */
export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error'

export type Logger = {
  readonly id: string
  readonly log: (level: LogLevel, message: string, extras?: Readonly<Record<string, unknown>>) => void
  readonly child: (id: string) => Logger
}

/** Live usage counters for the Budget object. Mutated in place by
 *  `budget.record`; declared mutable deliberately so hot-path harnesses can
 *  accumulate usage without allocating. */
export type BudgetUsage = {
  tokens: number
  usd: number
  wall_ms: number
}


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
