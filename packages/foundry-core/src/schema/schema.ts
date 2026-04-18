import type { z } from 'zod'

import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { schema_violation, type StepErrorPhase } from '../errors.ts'

/**
 * A thin wrapper over a Zod schema. Foundry validates every input and every
 * output through a Schema; the `name` is what shows up in SchemaViolation
 * errors, and `to_json_schema` produces the descriptor form used by
 * {@link describe}.
 *
 * @example
 * import { z } from 'zod'
 * const user: Schema<{ id: string }> = infer_schema('user', z.object({ id: z.string() }))
 * const r = user.parse({ id: 'abc' })
 */
export type Schema<T> = {
  readonly name: string
  readonly parse: (value: unknown) => Result<T>
  readonly to_json_schema: () => Readonly<Record<string, unknown>>
  // Internal: retained so hydrate() can reuse an existing Zod schema rather
  // than re-derive one from JSON Schema. Consumers should not rely on it.
  readonly _zod?: z.ZodTypeAny
}

/**
 * Build a Schema<T> from a named Zod schema. The inferred TypeScript type
 * flows from Zod, so one declaration drives both runtime validation and
 * compile-time types.
 *
 * @example
 * import { z } from 'zod'
 * const user_schema = infer_schema('user', z.object({ id: z.string() }))
 * // user_schema.parse({ id: 'abc' }) → { ok: true, value: { id: 'abc' } }
 */
export const infer_schema = <Z extends z.ZodTypeAny>(
  name: string,
  zod_schema: Z
): Schema<z.infer<Z>> => ({
  name,
  parse: (value) => {
    const res = zod_schema.safeParse(value)
    if (res.success) return ok(res.data)
    const issues = res.error.issues.map((i) => ({
      path: i.path,
      message: i.message,
    }))
    return err(
      schema_violation({ step_id: '', phase: 'input_validation', schema_name: name, issues })
    )
  },
  to_json_schema: () => zod_to_json_schema(zod_schema, name),
  _zod: zod_schema,
})

/**
 * Pre-built schema that passes any value through untouched. Used by primitives
 * like `passthrough` and `checkpoint` that do not change the value they see.
 *
 * @example
 * const r = any_schema('anything').parse({ whatever: true })
 * if (r.ok) console.log(r.value) // { whatever: true }
 */
export const any_schema = <T = unknown>(name = 'any'): Schema<T> => ({
  name,
  // Pass-through: `any_schema` is the documented "unchecked" schema; the
  // caller opts into unsafe coercion by choosing this over a typed one.
  // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
  parse: (value) => ok(value as T),
  to_json_schema: () => ({ type: 'object', additionalProperties: true }),
})

/**
 * Run a Schema against an input value and tag the failure with the step id
 * plus the `input_validation` phase. Returns a Result so callers can stay
 * out of the try/catch world.
 *
 * @example
 * const r = validate_input(user_schema, raw, 'load_user')
 * if (!r.ok) return r
 */
export const validate_input = <T>(
  schema: Schema<T>,
  input: unknown,
  step_id: string
): Result<T> => validate_with_phase(schema, input, step_id, 'input_validation')

/**
 * Same as {@link validate_input} but tags failures with the
 * `output_validation` phase. Used by the engine on step return values.
 *
 * @example
 * const r = validate_output(user_schema, step_output, 'load_user')
 * if (!r.ok && r.error.kind === 'schema_violation') {
 *   // the step returned something its output schema rejected
 * }
 */
export const validate_output = <T>(
  schema: Schema<T>,
  output: unknown,
  step_id: string
): Result<T> => validate_with_phase(schema, output, step_id, 'output_validation')

const validate_with_phase = <T>(
  schema: Schema<T>,
  value: unknown,
  step_id: string,
  phase: StepErrorPhase
): Result<T> => {
  const r = schema.parse(value)
  if (r.ok) return r
  // parse returns a SchemaViolation with an empty step_id; rewrite it with
  // the caller-provided id and phase.
  const e = r.error
  if (e.kind === 'schema_violation') {
    return err(schema_violation({ ...e, step_id, phase }))
  }
  return r
}

// Minimal Zod → JSON Schema emitter. We only need enough structure to
// round-trip descriptors; fancy cases fall back to `type: 'object'`.
const zod_to_json_schema = (zod_schema: z.ZodTypeAny, title: string): Record<string, unknown> => {
  const def = (zod_schema as { _def?: { typeName?: string } })._def
  const type_name = def?.typeName
  const base: Record<string, unknown> = { title }
  switch (type_name) {
    case 'ZodString':
      return { ...base, type: 'string' }
    case 'ZodNumber':
      return { ...base, type: 'number' }
    case 'ZodBoolean':
      return { ...base, type: 'boolean' }
    case 'ZodAny':
    case 'ZodUnknown':
      return base
    default:
      return { ...base, type: 'object' }
  }
}
