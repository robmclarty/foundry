// Context factories. `make_context` builds a top-level Context; `scope_child`
// returns a fresh Context scoped to a child step with a sub-budget, a prefixed
// logger, linked abort signal, and an independent extensions record. The
// parent Context never sees the child's writes — flat context kills
// recursive composition.

import type {
  Budget,
  BudgetLimit,
  BudgetUsage,
  Context,
  EngineEvent,
  GitInterface,
  Logger,
  LogLevel,
  Step,
} from '../types.ts'
import { harness_name, provider_name, type HarnessName, type ProviderName } from '../brands.ts'
import type { Harness, Provider } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'

const NOOP_EMIT = (_e: EngineEvent): void => {
  // default no-op emitter
}

/**
 * Construct a {@link Logger}. The optional `write` callback receives a
 * {@link LogEntry} per `log` call; by default entries are discarded, which
 * is the right behaviour for unit tests that don't care about logs.
 *
 * @example
 * const entries: LogEntry[] = []
 * const log = make_logger('root', (e) => entries.push(e))
 * log.log('info', 'workflow started')
 * log.child('plan').log('debug', 'planning', { items: 3 })
 */
export const make_logger = (id: string, write?: (entry: LogEntry) => void): Logger => {
  const impl: Logger = {
    id,
    log: (level, message, extras) => {
      write?.({ level, message, logger_id: id, extras: extras ?? {}, ts: Date.now() })
    },
    child: (child_id) => make_logger(`${id}.${child_id}`, write),
  }
  return impl
}

/**
 * One log record produced by a {@link Logger}. Consumers receive these via
 * the `write` callback they hand to {@link make_logger}.
 *
 * @example
 * const entry: LogEntry = {
 *   level: 'warn',
 *   message: 'retrying',
 *   logger_id: 'root.plan',
 *   extras: { attempt: 2 },
 *   ts: Date.now(),
 * }
 */
export type LogEntry = {
  readonly level: LogLevel
  readonly message: string
  readonly logger_id: string
  readonly extras: Readonly<Record<string, unknown>>
  readonly ts: number
}

const make_fresh_usage = (): BudgetUsage => ({ tokens: 0, usd: 0, wall_ms: 0 })

const pick_min = (
  a: number | undefined,
  b: number | undefined
): number | undefined => {
  if (a === undefined) return b
  if (b === undefined) return a
  return Math.min(a, b)
}

/**
 * Build a Budget given a limit. `record` mutates usage in place; `check`
 * returns whether the usage still fits inside the declared limit; `child`
 * returns a sub-budget whose limit is min(parent_limit, sub_limit) per
 * dimension (so child budgets cannot escape the parent cap).
 *
 * @example
 * const b = make_budget({ tokens: 1000 })
 * b.record({ tokens: 100 })
 * if (!b.check().ok) throw new Error('budget blown')
 */
export const make_budget = (limit: BudgetLimit = {}): Budget => {
  const used = make_fresh_usage()
  const self: Budget = {
    limit,
    used,
    record: (delta) => {
      used.tokens += delta.tokens ?? 0
      used.usd += delta.usd ?? 0
      used.wall_ms += delta.wall_ms ?? 0
    },
    check: () => {
      if (limit.tokens !== undefined && used.tokens > limit.tokens) {
        return { ok: false, reason: `tokens ${used.tokens} > ${limit.tokens}` }
      }
      if (limit.usd !== undefined && used.usd > limit.usd) {
        return { ok: false, reason: `usd ${used.usd} > ${limit.usd}` }
      }
      if (limit.wall_ms !== undefined && used.wall_ms > limit.wall_ms) {
        return { ok: false, reason: `wall_ms ${used.wall_ms} > ${limit.wall_ms}` }
      }
      return { ok: true }
    },
    child: (sub_limit) => {
      const tokens = pick_min(limit.tokens, sub_limit?.tokens)
      const usd = pick_min(limit.usd, sub_limit?.usd)
      const wall_ms = pick_min(limit.wall_ms, sub_limit?.wall_ms)
      const merged: BudgetLimit = {
        ...(tokens !== undefined ? { tokens } : {}),
        ...(usd !== undefined ? { usd } : {}),
        ...(wall_ms !== undefined ? { wall_ms } : {}),
      }
      return make_budget(merged)
    },
  }
  return self
}

/**
 * Build a GitInterface stub that records tags in memory and never shells
 * out. The real engine replaces this with a subprocess-backed
 * implementation (future work). For now the mock covers unit tests and
 * the `checkpoint` primitive's round-trip.
 *
 * @example
 * const git = make_memory_git()
 * await git.tag('after_plan', 'checkpoint')
 * expect(git.tags.map((t) => t.id)).toContain('after_plan')
 */
export const make_memory_git = (): GitInterface & {
  readonly tags: ReadonlyArray<{ readonly id: string; readonly message: string | undefined }>
  readonly set_clean: (clean: boolean) => void
} => {
  const tags: { id: string; message: string | undefined }[] = []
  let clean = true
  let head = 'HEAD'
  const api: GitInterface = {
    tag: async (id, message) => {
      if (!clean) {
        return err({
          kind: 'provider_error',
          step_id: '',
          phase: 'run',
          provider: 'git',
          cause: 'dirty_tree',
          message: `git tag ${id} refused: working tree is dirty`,
        })
      }
      tags.push({ id, message })
      head = id
      return ok<void>(undefined as unknown as void)
    },
    is_clean: async (): Promise<Result<boolean>> => ok(clean),
    head: async (): Promise<Result<string>> => ok(head),
    reset_hard: async (ref) => {
      head = ref
      return ok<void>(undefined as unknown as void)
    },
  }
  return Object.assign(api, {
    get tags() {
      return tags
    },
    set_clean: (c: boolean) => {
      clean = c
    },
  })
}

/**
 * Options accepted by {@link make_context}. All fields are optional; sane
 * defaults apply.
 *
 * @example
 * const options: MakeContextOptions = {
 *   harnesses: [make_mock_harness({ responses: [] })],
 *   extensions: { request_id: 'abc123' },
 * }
 */
export type MakeContextOptions = {
  readonly logger?: Logger
  readonly budget?: Budget
  readonly harnesses?: ReadonlyMap<HarnessName, Harness> | ReadonlyArray<Harness>
  readonly providers?: ReadonlyMap<ProviderName, Provider> | ReadonlyArray<Provider>
  readonly cwd?: string
  readonly git?: GitInterface
  readonly abort?: AbortSignal
  readonly emit?: (event: EngineEvent) => void
  readonly extensions?: Record<string, unknown>
}

const coerce_harness_map = (
  value: ReadonlyMap<HarnessName, Harness> | ReadonlyArray<Harness> | undefined
): ReadonlyMap<HarnessName, Harness> => {
  if (!value) return new Map()
  if (value instanceof Map) return value
  const m = new Map<HarnessName, Harness>()
  for (const h of value as readonly Harness[]) m.set(h.name, h)
  return m
}

const coerce_provider_map = (
  value: ReadonlyMap<ProviderName, Provider> | ReadonlyArray<Provider> | undefined
): ReadonlyMap<ProviderName, Provider> => {
  if (!value) return new Map()
  if (value instanceof Map) return value
  const m = new Map<ProviderName, Provider>()
  for (const p of value as readonly Provider[]) m.set(p.name, p)
  return m
}

/**
 * Build a top-level Context with reasonable defaults. Every field that an
 * engine run needs is filled in; callers override whichever slots they
 * actually care about.
 *
 * @example
 * const ctx = make_context({ harnesses: [mock_harness()] })
 * const result = await run(workflow, input, ctx)
 */
export const make_context = (options: MakeContextOptions = {}): Context => {
  const logger = options.logger ?? make_logger('root')
  const budget = options.budget ?? make_budget({})
  const abort = options.abort ?? new AbortController().signal
  const ctx: Context = {
    logger,
    budget,
    harnesses: coerce_harness_map(options.harnesses),
    providers: coerce_provider_map(options.providers),
    cwd: options.cwd ?? process.cwd(),
    git: options.git ?? make_memory_git(),
    abort,
    emit: options.emit ?? NOOP_EMIT,
    extensions: options.extensions ?? {},
  }
  return ctx
}

/**
 * Produce a child Context scoped to a nested step. The child has:
 *   - a sub-budget bounded by the parent's limits
 *   - a logger whose id is prefixed with the child's step id
 *   - an AbortSignal linked to the parent's (parent abort triggers child)
 *   - a fresh extensions object so child writes do not leak upward
 *
 * @example
 * const parent = make_context()
 * const child = scope_child(parent, { id: step_id('plan') })
 * child.extensions.notes = 'isolated from parent'
 */
export const scope_child = (parent: Context, child_step: Pick<Step<unknown, unknown>, 'id'>): Context => {
  const child_abort = new AbortController()
  if (parent.abort.aborted) child_abort.abort(parent.abort.reason)
  const forward = (): void => child_abort.abort(parent.abort.reason)
  parent.abort.addEventListener('abort', forward, { once: true })
  return {
    ...parent,
    logger: parent.logger.child(child_step.id),
    budget: parent.budget.child(),
    abort: child_abort.signal,
    extensions: {},
  }
}

/**
 * Re-export brand constructors for the engine module so internal wiring
 * does not need to know where the brand helpers live. Both functions are
 * documented alongside their primary declarations in `brands.ts`.
 *
 * @example
 * const h = harness_name('mock')
 * const p = provider_name('anthropic')
 */
export { harness_name, provider_name }
