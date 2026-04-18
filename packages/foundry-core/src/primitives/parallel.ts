// `parallel(id, steps)` — runs children concurrently via Promise.allSettled
// so one failing child does not cancel its siblings. Returns a keyed record
// whose keys are child ids. Values are Results so callers can see which
// children succeeded.

import type { Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { ok } from '../result.ts'
import { step_id } from '../brands.ts'
import { any_schema, type Schema } from '../schema/schema.ts'
import { run } from '../engine/run.ts'

/**
 * Shape returned by a {@link parallel} composite. Keys are child ids;
 * each value is the child's Result so callers can inspect per-child
 * success or failure without losing sibling outputs.
 *
 * @example
 * const out: ParallelOutput = {
 *   a: { ok: true, value: 1 },
 *   b: { ok: false, error: { kind: 'timeout', step_id: 'b', phase: 'run', timeout_ms: 1000 } },
 * }
 */
export type ParallelOutput = Readonly<Record<string, Result<unknown>>>

/**
 * Fan out across children, run them all, and return a keyed record of
 * Results. Failure of one child never cancels a sibling.
 *
 * @example
 * const fan = parallel('fan', [
 *   step('a', async () => 1),
 *   step('b', async () => 2),
 * ])
 * const r = await run(fan, undefined, ctx)
 * // r.value === { a: { ok: true, value: 1 }, b: { ok: true, value: 2 } }
 */
export const parallel = <I = unknown>(
  id: string,
  children: readonly Step<unknown, unknown>[],
  options?: { readonly input_schema?: Schema<I> }
): Step<I, ParallelOutput> => {
  const input_schema = (options?.input_schema ?? any_schema<I>(`${id}.in`)) as Schema<I>
  const output_schema = any_schema<ParallelOutput>(`${id}.out`)
  const self: Step<I, ParallelOutput> = {
    id: step_id(id),
    kind: 'composite',
    input_schema,
    output_schema,
    describe: (): StepDescriptor => ({
      id,
      kind: 'composite',
      input_schema: input_schema.to_json_schema(),
      output_schema: output_schema.to_json_schema(),
      config: { primitive: 'parallel' },
      children: children.map((c) => c.describe()),
    }),
    run: async (input, ctx): Promise<Result<ParallelOutput>> => {
      const settled = await Promise.allSettled(
        children.map(async (child) => {
          const r = await run(child, input as unknown, ctx)
          return [child.id, r] as const
        })
      )
      const out: Record<string, Result<unknown>> = {}
      for (const [i, s] of settled.entries()) {
        const child = children[i]
        if (child === undefined) continue
        if (s.status === 'fulfilled') {
          const [cid, cr] = s.value
          out[String(cid)] = cr
        } else {
          // Should not happen — run catches its own throws — but keep a
          // defensive branch so a misbehaving custom Step cannot take the
          // whole parallel down with it.
          out[String(child.id)] = {
            ok: false,
            error: {
              kind: 'provider_error',
              step_id: child.id,
              phase: 'run',
              provider: 'engine',
              cause: s.reason,
              message: s.reason instanceof Error ? s.reason.message : String(s.reason),
            },
          }
        }
      }
      return ok(out as ParallelOutput)
    },
  }
  return self
}
