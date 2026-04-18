// The engine. A single function `run(step, input, ctx)` interprets every
// primitive. Leaves run their own body; composites delegate child runs
// back through `run`. Event emission, input validation, output validation,
// abort propagation, and scoped child contexts all live here so each
// primitive's own body can stay focused on its semantics.

import type { Context, Step } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { user_aborted, schema_violation } from '../errors.ts'
import { validate_input, validate_output } from '../schema/schema.ts'
import { scope_child } from './context.ts'

/**
 * Interpret a Step against an input and a Context. Returns a Result; the
 * engine never throws across a step boundary, never panics on a user
 * abort, and always emits `step_start` / `step_end` or `step_error` on
 * `ctx.emit`.
 *
 * @example
 * const r = await run(my_pipeline, { user: 'rob' }, ctx)
 * if (r.ok) console.log(r.value)
 */
export const run = async <I, O>(
  step: Step<I, O>,
  input: I,
  parent_ctx: Context
): Promise<Result<O>> => {
  const child_ctx = scope_child(parent_ctx, step)
  const start_ts = Date.now()
  const start_perf = now()
  child_ctx.emit({ type: 'step_start', step_id: step.id, kind: step.kind, ts: start_ts })

  // Fast-path abort.
  if (child_ctx.abort.aborted) {
    const e = user_aborted({ step_id: step.id, phase: 'run', reason: 'aborted_before_start' })
    child_ctx.emit({
      type: 'step_error',
      step_id: step.id,
      kind: step.kind,
      ts: Date.now(),
      error_kind: e.kind,
    })
    return err(e)
  }

  // Input validation.
  const input_ok = validate_input(step.input_schema, input, step.id)
  if (!input_ok.ok) {
    child_ctx.emit({
      type: 'step_error',
      step_id: step.id,
      kind: step.kind,
      ts: Date.now(),
      error_kind: input_ok.error.kind,
    })
    return input_ok
  }

  // Run the body. The step is responsible for catching its own exceptions
  // and turning them into `{ ok: false, error }`. If it misbehaves and
  // throws, we convert the throw into a SchemaViolation-shaped error
  // tagged at the run phase so the engine still returns a value.
  let body_result: Result<O>
  try {
    body_result = await step.run(input_ok.value, child_ctx)
  } catch (cause) {
    body_result = err<O>({
      kind: 'provider_error',
      step_id: step.id,
      phase: 'run',
      provider: 'engine',
      cause,
      message: cause instanceof Error ? cause.message : String(cause),
    })
  }

  if (!body_result.ok) {
    // If the step reported an abort while our own signal is tripped, keep
    // the abort variant; otherwise forward whatever it produced.
    child_ctx.emit({
      type: 'step_error',
      step_id: step.id,
      kind: step.kind,
      ts: Date.now(),
      error_kind: body_result.error.kind,
    })
    return body_result
  }

  // Output validation.
  const output_ok = validate_output(step.output_schema, body_result.value, step.id)
  if (!output_ok.ok) {
    child_ctx.emit({
      type: 'step_error',
      step_id: step.id,
      kind: step.kind,
      ts: Date.now(),
      error_kind: output_ok.error.kind,
    })
    // Narrow helper: rewrap SchemaViolation under output_validation (already
    // set by validate_output). If anything else came back, just forward it.
    if (output_ok.error.kind === 'schema_violation') {
      return err(schema_violation(output_ok.error))
    }
    return output_ok
  }

  const end_ts = Date.now()
  child_ctx.emit({
    type: 'step_end',
    step_id: step.id,
    kind: step.kind,
    ts: end_ts,
    duration_ms: now() - start_perf,
  })
  return ok(output_ok.value)
}

const now = (): number => {
  // Use performance.now when available for sub-ms resolution; fall back to
  // Date for environments that lack it.
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}
