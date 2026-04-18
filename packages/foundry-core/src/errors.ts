// Tagged union of step errors. Every variant carries, at minimum, a step id
// and a phase; where applicable it also carries an original cause so a single
// log line is enough to diagnose the failure.

/**
 * Phase the step was in when it failed. `input_validation` and
 * `output_validation` fire when the schema rejects a value; `run` covers
 * the body of the step; `harness_resolution` is for agent steps that
 * failed to locate a harness.
 *
 * @example
 * const phase: StepErrorPhase = 'input_validation'
 */
export type StepErrorPhase =
  | 'input_validation'
  | 'output_validation'
  | 'harness_resolution'
  | 'run'

/**
 * A declared budget limit was exceeded. Carries the declared `limit` and
 * the actual `used` counters so a reviewer can see what blew.
 *
 * @example
 * const e: BudgetExceeded = {
 *   kind: 'budget_exceeded',
 *   step_id: 'plan',
 *   phase: 'run',
 *   limit: { tokens: 100 },
 *   used: { tokens: 120 },
 * }
 */
export type BudgetExceeded = {
  readonly kind: 'budget_exceeded'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly limit: { readonly tokens?: number; readonly usd?: number; readonly wall_ms?: number }
  readonly used: { readonly tokens?: number; readonly usd?: number; readonly wall_ms?: number }
}

/**
 * An agent step asked for a harness (or a capability on that harness) the
 * context could not satisfy. `reason` names the missing piece so the
 * message is actionable.
 *
 * @example
 * const e: HarnessUnavailable = {
 *   kind: 'harness_unavailable',
 *   step_id: 'summarize',
 *   phase: 'harness_resolution',
 *   harness: 'claude-code',
 *   reason: 'missing capability: tools',
 * }
 */
export type HarnessUnavailable = {
  readonly kind: 'harness_unavailable'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly harness: string
  readonly reason: string
}

/**
 * A schema rejected a value at an engine boundary. Carries `schema_name`
 * and the list of validator issues, each with a path and a message.
 *
 * @example
 * const e: SchemaViolation = {
 *   kind: 'schema_violation',
 *   step_id: 'plan',
 *   phase: 'input_validation',
 *   schema_name: 'PlanInput',
 *   issues: [{ path: ['title'], message: 'expected string' }],
 * }
 */
export type SchemaViolation = {
  readonly kind: 'schema_violation'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly schema_name: string
  readonly issues: readonly { readonly path: readonly (string | number)[]; readonly message: string }[]
}

/**
 * A step exceeded its wall-time allowance. `timeout_ms` records the
 * declared limit.
 *
 * @example
 * const e: Timeout = {
 *   kind: 'timeout',
 *   step_id: 'slow_agent',
 *   phase: 'run',
 *   timeout_ms: 30_000,
 * }
 */
export type Timeout = {
  readonly kind: 'timeout'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly timeout_ms: number
}

/**
 * A provider or harness reported a failure. `provider` names the source;
 * `cause` preserves the raw payload the harness surfaced; `message` is
 * the human-readable one-liner.
 *
 * @example
 * const e: ProviderError = {
 *   kind: 'provider_error',
 *   step_id: 'summarize',
 *   phase: 'run',
 *   provider: 'anthropic',
 *   cause: new Error('timeout'),
 *   message: 'upstream timeout',
 * }
 */
export type ProviderError = {
  readonly kind: 'provider_error'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly provider: string
  readonly cause: unknown
  readonly message: string
}

/**
 * A composite's child returned a failure. `child_id` names which child
 * blew; `cause` is the original child `StepError` so callers can pattern-
 * match through the layers.
 *
 * @example
 * const e: CompositeChildFailed = {
 *   kind: 'composite_child_failed',
 *   step_id: 'pipeline',
 *   phase: 'run',
 *   child_id: 'summarize',
 *   cause: {
 *     kind: 'timeout',
 *     step_id: 'summarize',
 *     phase: 'run',
 *     timeout_ms: 30_000,
 *   },
 * }
 */
export type CompositeChildFailed = {
  readonly kind: 'composite_child_failed'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly child_id: string
  readonly cause: StepError
}

/**
 * An abort signal fired before the step finished. `reason` is an optional
 * free-form tag the cancelling side can use to differentiate causes
 * (timeout vs. user cancel vs. parent cascade).
 *
 * @example
 * const e: UserAborted = {
 *   kind: 'user_aborted',
 *   step_id: 'plan',
 *   phase: 'run',
 *   reason: 'user_cancelled',
 * }
 */
export type UserAborted = {
  readonly kind: 'user_aborted'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly reason?: string
}

/**
 * Tagged union spanning every failure mode a step can report. Combinators
 * pattern-match on `kind`; the engine never converts a StepError back into
 * a thrown Error.
 *
 * @example
 * const handle = (e: StepError): string => {
 *   switch (e.kind) {
 *     case 'budget_exceeded': return `over budget on ${e.step_id}`
 *     case 'user_aborted': return `aborted: ${e.step_id}`
 *     default: return `${e.kind} on ${e.step_id}`
 *   }
 * }
 */
export type StepError =
  | BudgetExceeded
  | HarnessUnavailable
  | SchemaViolation
  | Timeout
  | ProviderError
  | CompositeChildFailed
  | UserAborted

/**
 * Kinds counted by the contract test. Do not rely on `Object.keys` here — the
 * static count is what the contract pins.
 *
 * @example
 * expect(STEP_ERROR_KINDS).toHaveLength(7)
 * expect(STEP_ERROR_KINDS).toContain('timeout')
 */
export const STEP_ERROR_KINDS = [
  'budget_exceeded',
  'harness_unavailable',
  'schema_violation',
  'timeout',
  'provider_error',
  'composite_child_failed',
  'user_aborted',
] as const satisfies readonly StepError['kind'][]

/**
 * Construct a {@link BudgetExceeded} error. Thin helper; exists mainly to
 * keep the literal `kind` and document required fields at the call site.
 *
 * @example
 * return err(
 *   budget_exceeded({
 *     step_id: 'plan',
 *     phase: 'run',
 *     limit: { tokens: 100 },
 *     used: { tokens: 200 },
 *   })
 * )
 */
export const budget_exceeded = (args: Omit<BudgetExceeded, 'kind'>): BudgetExceeded => ({
  kind: 'budget_exceeded',
  ...args,
})

/**
 * Construct a {@link HarnessUnavailable} error.
 *
 * @example
 * return err(
 *   harness_unavailable({
 *     step_id: 'summarize',
 *     phase: 'harness_resolution',
 *     harness: 'claude-code',
 *     reason: 'missing capability: tools',
 *   })
 * )
 */
export const harness_unavailable = (
  args: Omit<HarnessUnavailable, 'kind'>
): HarnessUnavailable => ({ kind: 'harness_unavailable', ...args })

/**
 * Construct a {@link SchemaViolation} error.
 *
 * @example
 * return err(
 *   schema_violation({
 *     step_id: 'plan',
 *     phase: 'input_validation',
 *     schema_name: 'PlanInput',
 *     issues: [{ path: ['title'], message: 'expected string' }],
 *   })
 * )
 */
export const schema_violation = (args: Omit<SchemaViolation, 'kind'>): SchemaViolation => ({
  kind: 'schema_violation',
  ...args,
})

/**
 * Construct a {@link Timeout} error.
 *
 * @example
 * return err(
 *   timeout({ step_id: 'slow', phase: 'run', timeout_ms: 30_000 })
 * )
 */
export const timeout = (args: Omit<Timeout, 'kind'>): Timeout => ({ kind: 'timeout', ...args })

/**
 * Construct a {@link ProviderError}. Preserves `cause` verbatim so the raw
 * provider payload survives into the log.
 *
 * @example
 * return err(
 *   provider_error({
 *     step_id: 'summarize',
 *     phase: 'run',
 *     provider: 'anthropic',
 *     cause: 'rate_limited',
 *     message: 'upstream rate limit',
 *   })
 * )
 */
export const provider_error = (args: Omit<ProviderError, 'kind'>): ProviderError => ({
  kind: 'provider_error',
  ...args,
})

/**
 * Construct a {@link CompositeChildFailed} error, wrapping the original
 * child failure as `cause` so callers can pattern-match through layers.
 *
 * @example
 * return err(
 *   composite_child_failed({
 *     step_id: 'pipeline',
 *     phase: 'run',
 *     child_id: 'summarize',
 *     cause: { kind: 'timeout', step_id: 'summarize', phase: 'run', timeout_ms: 30_000 },
 *   })
 * )
 */
export const composite_child_failed = (
  args: Omit<CompositeChildFailed, 'kind'>
): CompositeChildFailed => ({ kind: 'composite_child_failed', ...args })

/**
 * Construct a {@link UserAborted} error.
 *
 * @example
 * return err(
 *   user_aborted({ step_id: 'plan', phase: 'run', reason: 'user_cancelled' })
 * )
 */
export const user_aborted = (args: Omit<UserAborted, 'kind'>): UserAborted => ({
  kind: 'user_aborted',
  ...args,
})
