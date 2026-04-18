// `branch(id, arms, fallback?)` — evaluates arm predicates in order; runs
// the first match. Falls back if none match; errors with CompositeChildFailed
// if no match and no fallback is given.

import type { Context, Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err } from '../result.ts'
import { step_id } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'
import { composite_child_failed, user_aborted } from '../errors.ts'
import { run } from '../engine/run.ts'

/**
 * One arm of a {@link branch}. `when` is the predicate; `body` runs when
 * the predicate returns true and no earlier arm matched.
 *
 * @example
 * const arm: BranchArm<number, string> = {
 *   id: 'small',
 *   when: (n) => n < 10,
 *   body: step('small_body', async (n) => `small ${n}`),
 * }
 */
export type BranchArm<I, O> = {
  readonly id: string
  readonly when: (input: I, ctx: Context) => boolean | Promise<boolean>
  readonly body: Step<I, O>
}

/**
 * Optional schema overrides for {@link branch}. By default the branch
 * inherits its schemas from the first arm / fallback.
 *
 * @example
 * const options: BranchOptions<number, string> = {
 *   input_schema: infer_schema('branch.in', z.number()),
 *   output_schema: infer_schema('branch.out', z.string()),
 * }
 */
export type BranchOptions<I, O> = {
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
}

/**
 * Choose one of several branches based on a predicate. The first arm whose
 * `when(input)` returns true runs its body. If nothing matches and a
 * fallback is given, the fallback runs; otherwise the branch errors with a
 * `CompositeChildFailed` whose `child_id` is the branch's own id.
 *
 * @example
 * const choose = branch('choose', [
 *   { id: 'small', when: (n: number) => n < 10, body: step('s', async (n) => `small ${n}`) },
 *   { id: 'big',   when: (n: number) => n >= 10, body: step('b', async (n) => `big ${n}`) },
 * ])
 */
export const branch = <I = unknown, O = unknown>(
  id: string,
  arms: readonly BranchArm<I, O>[],
  fallback?: Step<I, O>,
  options?: BranchOptions<I, O>
): Step<I, O> => {
  if (arms.length === 0 && !fallback) {
    // Construction-time arg validation; factory cannot return Result because
    // its type is Step<I, O>.
    throw new Error(`branch ${id}: needs at least one arm or a fallback`) // ast-grep-ignore: no-throw-in-step
  }
  const input_schema = options?.input_schema ??
    arms[0]?.body.input_schema ??
    any_schema<I>(`${id}.in`)
  const output_schema = options?.output_schema ??
    arms[0]?.body.output_schema ??
    fallback?.output_schema ??
    any_schema<O>(`${id}.out`)
  const self: Step<I, O> = {
    id: step_id(id),
    kind: 'composite',
    input_schema,
    output_schema,
    describe: (): StepDescriptor => ({
      id,
      kind: 'composite',
      input_schema: input_schema.to_json_schema(),
      output_schema: output_schema.to_json_schema(),
      config: { primitive: 'branch', arm_ids: arms.map((a) => a.id), has_fallback: fallback !== undefined },
      children: [
        ...arms.map((a) => a.body.describe()),
        ...(fallback ? [fallback.describe()] : []),
      ],
    }),
    run: async (input, ctx): Promise<Result<O>> => {
      for (const arm of arms) {
        if (ctx.abort.aborted) {
          return err(user_aborted({ step_id: id, phase: 'run', reason: 'aborted_in_branch' }))
        }
        const matched = await arm.when(input, ctx)
        if (matched) {
          const r = await run(arm.body, input, ctx)
          if (!r.ok) {
            return err(
              composite_child_failed({
                step_id: id,
                phase: 'run',
                child_id: arm.body.id,
                cause: r.error,
              })
            )
          }
          return r
        }
      }
      if (fallback) {
        const r = await run(fallback, input, ctx)
        if (!r.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: fallback.id,
              cause: r.error,
            })
          )
        }
        return r
      }
      return err(
        composite_child_failed({
          step_id: id,
          phase: 'run',
          child_id: id,
          cause: {
            kind: 'schema_violation',
            step_id: id,
            phase: 'run',
            schema_name: 'branch_predicate',
            issues: [{ path: [], message: 'no arm matched and no fallback provided' }],
          },
        })
      )
    },
  }
  return self
}
