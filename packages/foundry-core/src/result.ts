import type { StepError } from './errors.ts'

/**
 * A tagged union carrying either a success value or a typed error. Failures
 * in Foundry are values, not thrown exceptions; every step and every
 * combinator produces a Result.
 *
 * @example
 * const r: Result<number> = ok(42)
 * if (r.ok) console.log(r.value)
 * else console.error(r.error.kind)
 */
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: StepError; readonly partial?: unknown }

/**
 * Wrap a value in a successful Result.
 *
 * @example
 * const r = ok(42)
 * if (r.ok) console.log(r.value) // 42
 */
export const ok = <T>(value: T): Result<T> => ({ ok: true, value })

/**
 * Wrap a StepError in a failed Result, optionally carrying a partial output
 * produced before the failure (useful for long-running composites).
 *
 * @example
 * const r = err({ kind: 'timeout', step_id: 'fetch', phase: 'run', timeout_ms: 5000 })
 * if (!r.ok) console.log(r.error.kind) // 'timeout'
 */
export const err = <T>(error: StepError, partial?: unknown): Result<T> => {
  const base = { ok: false as const, error }
  return partial === undefined ? base : { ...base, partial }
}

/**
 * Transform the success value of a Result without affecting its failure
 * shape. A failure is passed through unchanged.
 *
 * @example
 * const doubled = map_result(ok(2), (n) => n * 2) // ok(4)
 * const passed_through = map_result(err({ ... }), (n) => n * 2) // unchanged
 */
export const map_result = <T, U>(r: Result<T>, fn: (value: T) => U): Result<U> =>
  r.ok ? ok(fn(r.value)) : r

/**
 * Chain a Result-returning function onto a Result. If the input is a
 * failure, `fn` is not called; otherwise the produced Result replaces the
 * current one.
 *
 * @example
 * const parsed = flat_map_result(ok('42'), (s) => {
 *   const n = Number(s)
 *   return Number.isFinite(n) ? ok(n) : err({ kind: 'schema_violation', ... })
 * })
 */
export const flat_map_result = <T, U>(
  r: Result<T>,
  fn: (value: T) => Result<U>
): Result<U> => (r.ok ? fn(r.value) : r)
