// `step(id, fn)` — the leaf script primitive. The body may return a plain
// value or a Result; exceptions are caught and converted to a typed error
// so the engine never sees a thrown.

import type { Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { ok, err } from '../result.ts'
import { step_id, type StepId } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'
import type { Context } from '../types.ts'

/**
 * Body of a leaf `step`. Returns either a raw value (wrapped into `ok`) or
 * a `Result`; exceptions the body throws are caught and converted into a
 * typed `provider_error`.
 *
 * @example
 * const fn: StepFn<string, number> = async (raw) => {
 *   const n = Number(raw)
 *   return Number.isFinite(n) ? n : err({ kind: 'schema_violation', ... })
 * }
 */
export type StepFn<I, O> = (input: I, ctx: Context) => Promise<O | Result<O>>

/**
 * Optional configuration for {@link step}. `input_schema`/`output_schema`
 * default to permissive `any_schema` wrappers; `pure_filesystem` is the
 * opt-in flag that lets the step nest inside `shadow_eval`.
 *
 * @example
 * const options: StepOptions<string, string> = {
 *   input_schema: infer_schema('in', z.string()),
 *   output_schema: infer_schema('out', z.string()),
 *   pure_filesystem: true,
 * }
 */
export type StepOptions<I, O> = {
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
  /** Declare this step as pure-filesystem, allowing it inside `shadow_eval`.
   *  Set only if the body mutates at most files under the working tree. */
  readonly pure_filesystem?: boolean
}

/**
 * Build a leaf script Step. The body function may return either a raw
 * value (wrapped into `ok`) or a `Result`; exceptions are caught and
 * surfaced as `provider_error` with `provider: 'script'`.
 *
 * @example
 * const uppercase = step<string, string>('uppercase', async (s) => s.toUpperCase())
 * const safe_parse = step<string, number>('parse_int', async (raw) => {
 *   const n = Number(raw)
 *   return Number.isFinite(n) ? ok(n) : err({ kind: 'schema_violation', ... })
 * })
 */
export const step = <I, O>(
  id: string,
  fn: StepFn<I, O>,
  options: StepOptions<I, O> = {}
): Step<I, O> => {
  const sid: StepId = step_id(id)
  const input_schema = options.input_schema ?? (any_schema<I>(`${id}.in`) as Schema<I>)
  const output_schema = options.output_schema ?? (any_schema<O>(`${id}.out`) as Schema<O>)
  const self: Step<I, O> = {
    id: sid,
    kind: 'script',
    input_schema,
    output_schema,
    describe: (): StepDescriptor => ({
      id,
      kind: 'script',
      input_schema: input_schema.to_json_schema(),
      output_schema: output_schema.to_json_schema(),
      config: options.pure_filesystem ? { pure_filesystem: true } : {},
    }),
    run: async (input, ctx) => {
      try {
        const raw = await fn(input, ctx)
        if (is_result<O>(raw)) return raw
        return ok(raw)
      } catch (cause) {
        return err({
          kind: 'provider_error',
          step_id: id,
          phase: 'run',
          provider: 'script',
          cause,
          message: cause instanceof Error ? cause.message : String(cause),
        })
      }
    },
  }
  return self
}

const is_result = <O>(value: unknown): value is Result<O> => {
  if (value === null || typeof value !== 'object') return false
  const obj = value as { ok?: unknown }
  return typeof obj.ok === 'boolean'
}
