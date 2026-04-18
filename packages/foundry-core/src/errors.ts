// Tagged union of step errors. Every variant carries, at minimum, a step id
// and a phase; where applicable it also carries an original cause so a single
// log line is enough to diagnose the failure.

/**
 * Phase the step was in when it failed. `input_validation` and
 * `output_validation` fire when the schema rejects a value; `run` covers
 * the body of the step; `harness_resolution` is for agent steps that
 * failed to locate a harness.
 */
export type StepErrorPhase =
  | 'input_validation'
  | 'output_validation'
  | 'harness_resolution'
  | 'run'

export type BudgetExceeded = {
  readonly kind: 'budget_exceeded'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly limit: { readonly tokens?: number; readonly usd?: number; readonly wall_ms?: number }
  readonly used: { readonly tokens?: number; readonly usd?: number; readonly wall_ms?: number }
}

export type HarnessUnavailable = {
  readonly kind: 'harness_unavailable'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly harness: string
  readonly reason: string
}

export type SchemaViolation = {
  readonly kind: 'schema_violation'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly schema_name: string
  readonly issues: readonly { readonly path: readonly (string | number)[]; readonly message: string }[]
}

export type Timeout = {
  readonly kind: 'timeout'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly timeout_ms: number
}

export type ProviderError = {
  readonly kind: 'provider_error'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly provider: string
  readonly cause: unknown
  readonly message: string
}

export type CompositeChildFailed = {
  readonly kind: 'composite_child_failed'
  readonly step_id: string
  readonly phase: StepErrorPhase
  readonly child_id: string
  readonly cause: StepError
}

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
 */
export type StepError =
  | BudgetExceeded
  | HarnessUnavailable
  | SchemaViolation
  | Timeout
  | ProviderError
  | CompositeChildFailed
  | UserAborted

/** Kinds counted by the contract test. Do not rely on `Object.keys` here — the
 *  static count is what the contract pins. */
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
 * Constructor helpers. Hand-written so we can keep literal `kind` types.
 * They exist mainly to document the required fields at the call site.
 */
export const budget_exceeded = (args: Omit<BudgetExceeded, 'kind'>): BudgetExceeded => ({
  kind: 'budget_exceeded',
  ...args,
})

export const harness_unavailable = (
  args: Omit<HarnessUnavailable, 'kind'>
): HarnessUnavailable => ({ kind: 'harness_unavailable', ...args })

export const schema_violation = (args: Omit<SchemaViolation, 'kind'>): SchemaViolation => ({
  kind: 'schema_violation',
  ...args,
})

export const timeout = (args: Omit<Timeout, 'kind'>): Timeout => ({ kind: 'timeout', ...args })

export const provider_error = (args: Omit<ProviderError, 'kind'>): ProviderError => ({
  kind: 'provider_error',
  ...args,
})

export const composite_child_failed = (
  args: Omit<CompositeChildFailed, 'kind'>
): CompositeChildFailed => ({ kind: 'composite_child_failed', ...args })

export const user_aborted = (args: Omit<UserAborted, 'kind'>): UserAborted => ({
  kind: 'user_aborted',
  ...args,
})
