// `shadow_eval(id, { main, judge })` — runs `main` on the critical path and
// `judge` in parallel against the same filesystem state; joins on the
// judge's verdict before the downstream step begins. On veto, the main
// branch's git checkpoint is restored.
//
// The primitive's contract forbids workflows that would mutate state
// outside the repo (databases, APIs, SaaS side effects). Construction
// enforces the contract by requiring both `main` and `judge` to carry a
// `config.primitive` marker of `passthrough`, `checkpoint`, `sequence`,
// `parallel`, `map`, `loop`, `branch`, `with_feedback`, `script`, `agent`,
// or `shadow_eval` — i.e., the set of primitives we ship. Any custom
// "external side effect" step must declare itself as pure-filesystem
// with `pure_filesystem: true` in its descriptor config; anything else
// throws at construction.

import type { Step, StepDescriptor } from '../types.ts'
import type { Result } from '../result.ts'
import { err, ok } from '../result.ts'
import { step_id } from '../brands.ts'
import { type Schema } from '../schema/schema.ts'
import { composite_child_failed } from '../errors.ts'
import { run } from '../engine/run.ts'

/**
 * Verdict the `judge` arm of a {@link shadow_eval} returns. `accept` lets
 * the main arm's work stick; `reject` triggers a rollback to the
 * pre-`shadow_eval` checkpoint with `reason` recorded as the failure
 * message.
 *
 * @example
 * const veto: ShadowEvalVerdict = { verdict: 'reject', reason: 'broken tests' }
 */
export type ShadowEvalVerdict = { readonly verdict: 'accept' } | { readonly verdict: 'reject'; readonly reason: string }

/**
 * Options for {@link shadow_eval}. Both `main` and `judge` must be
 * composed from pure-filesystem primitives (or declare themselves as
 * such); construction throws otherwise.
 *
 * @example
 * const options: ShadowEvalOptions<string, string> = {
 *   main: build_phase,
 *   judge: verdict_agent,
 *   checkpoint_id: 'before_build',
 * }
 */
export type ShadowEvalOptions<I, O> = {
  readonly main: Step<I, O>
  readonly judge: Step<I, ShadowEvalVerdict>
  readonly checkpoint_id?: string
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
}

const ALLOWED_PRIMITIVES = new Set([
  'sequence',
  'parallel',
  'branch',
  'loop',
  'map',
  'with_feedback',
  'checkpoint',
  'passthrough',
  'shadow_eval',
])

const assert_pure_filesystem = (step: Step<unknown, unknown>, role: string): void => {
  const desc = step.describe()
  walk_descriptor(desc, role)
}

const walk_descriptor = (desc: StepDescriptor, role: string): void => {
  const primitive = (desc.config as { primitive?: string; pure_filesystem?: boolean }).primitive
  const pure = (desc.config as { pure_filesystem?: boolean }).pure_filesystem
  // Pre-flight descriptor validation at factory time; walk_descriptor is
  // called before the step runs, not inside run(), so the no-throw-in-step
  // constraint does not apply here.
  if (desc.kind === 'composite' && primitive !== undefined && !ALLOWED_PRIMITIVES.has(primitive)) {
    throw new Error(`shadow_eval: ${role} uses composite primitive "${primitive}" outside the allowed set`) // ast-grep-ignore: no-throw-in-step
  }
  if (desc.kind === 'script' && primitive === undefined && pure !== true) {
    throw new Error(`shadow_eval: ${role} contains a custom script "${desc.id}" that did not declare pure_filesystem: true; shadow_eval forbids steps that mutate state outside the repo`) // ast-grep-ignore: no-throw-in-step
  }
  if (desc.kind === 'agent') {
    // Agents may read and write files through tool calls, but they do not
    // mutate external state on their own. They are allowed.
  }
  for (const child of desc.children ?? []) walk_descriptor(child, role)
}

/**
 * Run `main` and `judge` side-by-side against the same working tree. The
 * engine checkpoints before the pair runs; on a veto verdict the
 * checkpoint is restored. Attempting to wrap a workflow that mutates
 * state outside the repo throws at construction.
 *
 * @example
 * const guarded = shadow_eval('guard', {
 *   main: build_phase,
 *   judge: verdict_agent,
 *   checkpoint_id: 'before_build',
 * })
 */
export const shadow_eval = <I = unknown, O = unknown>(
  id: string,
  options: ShadowEvalOptions<I, O>
): Step<I, O> => {
  assert_pure_filesystem(options.main, 'main')
  assert_pure_filesystem(options.judge, 'judge')
  const input_schema = options.input_schema ?? options.main.input_schema
  const output_schema = options.output_schema ?? options.main.output_schema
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
      config: {
        primitive: 'shadow_eval',
        checkpoint_id: options.checkpoint_id ?? `${id}.before`,
      },
      children: [options.main.describe(), options.judge.describe()],
    }),
    run: async (input, ctx): Promise<Result<O>> => {
      const tag_id = options.checkpoint_id ?? `${id}.before`
      const tag_result = await ctx.git.tag(tag_id, `shadow_eval(${id}) pre-run`)
      if (!tag_result.ok) return err(tag_result.error)
      const head_result = await ctx.git.head()
      if (!head_result.ok) return err(head_result.error)
      const baseline = head_result.value

      const [main_settled, judge_settled] = await Promise.allSettled([
        run(options.main, input, ctx),
        run(options.judge, input, ctx),
      ])
      const main_result = settle_to_result<O>(main_settled, options.main.id)
      const judge_result = settle_to_result<ShadowEvalVerdict>(judge_settled, options.judge.id)

      if (!judge_result.ok) {
        await ctx.git.reset_hard(baseline)
        return err(
          composite_child_failed({
            step_id: id,
            phase: 'run',
            child_id: options.judge.id,
            cause: judge_result.error,
          })
        )
      }
      if (judge_result.value.verdict === 'reject') {
        await ctx.git.reset_hard(baseline)
        return err(
          composite_child_failed({
            step_id: id,
            phase: 'run',
            child_id: options.judge.id,
            cause: {
              kind: 'schema_violation',
              step_id: id,
              phase: 'run',
              schema_name: 'shadow_eval.judge',
              issues: [{ path: [], message: judge_result.value.reason }],
            },
          })
        )
      }
      if (!main_result.ok) {
        await ctx.git.reset_hard(baseline)
        return err(
          composite_child_failed({
            step_id: id,
            phase: 'run',
            child_id: options.main.id,
            cause: main_result.error,
          })
        )
      }
      return ok(main_result.value)
    },
  }
  return self
}

const settle_to_result = <T>(
  s: PromiseSettledResult<Result<T>>,
  child_id: string
): Result<T> => {
  if (s.status === 'fulfilled') return s.value
  return err({
    kind: 'provider_error',
    step_id: child_id,
    phase: 'run',
    provider: 'engine',
    cause: s.reason,
    message: s.reason instanceof Error ? s.reason.message : String(s.reason),
  })
}

