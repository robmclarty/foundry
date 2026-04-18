// `ensemble(id, { specialists, synthesizer, mode })` — fans N specialists out
// in parallel, collects their proposals, then feeds the proposals to a
// synthesizer. Supports both `structured` (default) and `free_form` synthesis
// modes. Specialist failures never cancel siblings; the synthesizer decides
// what to do with partial output.

import type { Step, StepDescriptor, Context } from 'foundry-core'
import type { Result, StepError } from 'foundry-core'
import {
  any_schema,
  composite_child_failed,
  err,
  ok,
  run,
  schema_violation,
  step_id,
  parallel,
  type Schema,
} from 'foundry-core'

/**
 * Mode in which the synthesizer consumes specialist proposals.
 *
 * `structured` hands the synthesizer a validated
 * `{ proposals, failures }` bundle keyed by specialist id. `free_form`
 * hands the synthesizer a labelled string formed by joining the
 * specialists' proposals. The ensemble short-circuits when every
 * specialist fails; the synthesizer is not invoked.
 *
 * @example
 * const mode: EnsembleMode = 'structured'
 */
export type EnsembleMode = 'structured' | 'free_form'

/**
 * Bundle of proposals and failures produced by {@link ensemble}'s fan-out
 * stage. Keys are specialist step ids; `proposals` carries successful
 * outputs; `failures` records the typed error for each specialist that
 * failed.
 *
 * @example
 * const bundle: EnsembleProposals<string> = {
 *   proposals: { a: 'one', b: 'two' },
 *   failures: {},
 * }
 */
export type EnsembleProposals<P = unknown> = {
  readonly proposals: Readonly<Record<string, P>>
  readonly failures: Readonly<Record<string, StepError>>
}

/**
 * Options for the structured synthesis mode. `validate_proposal` narrows
 * each specialist's raw output into the refined proposal type; a
 * validator failure moves that specialist's output from `proposals` to
 * `failures`.
 *
 * @example
 * const options: EnsembleStructuredOptions<string, string> = {
 *   mode: 'structured',
 *   synthesizer: merge_agent,
 *   validate_proposal: (v) => typeof v === 'string' ? ok(v) : err(schema_violation({
 *     step_id: 'ensemble', phase: 'run', schema_name: 'proposal',
 *     issues: [{ path: [], message: 'expected string' }],
 *   })),
 * }
 */
export type EnsembleStructuredOptions<P, O> = {
  readonly mode: 'structured'
  readonly synthesizer: Step<EnsembleProposals<P>, O>
  readonly validate_proposal?: (value: unknown) => Result<P>
}

/**
 * Options for the free-form synthesis mode. `join` formats the successful
 * specialist outputs into a single string; the default join labels each
 * block with its specialist id and separates blocks with a blank line.
 *
 * @example
 * const options: EnsembleFreeFormOptions<string> = {
 *   mode: 'free_form',
 *   synthesizer: summarize_agent,
 *   join: (entries) => entries.map(([id, body]) => `[${id}] ${body}`).join('\n'),
 * }
 */
export type EnsembleFreeFormOptions<O> = {
  readonly mode: 'free_form'
  readonly synthesizer: Step<string, O>
  readonly join?: (entries: readonly (readonly [string, string])[]) => string
}

/**
 * Full options accepted by {@link ensemble}. `specialists` is the fan-out
 * child list; `mode` discriminates between structured and free-form
 * synthesis; `synthesizer` consumes the collected proposals.
 *
 * @example
 * const options: EnsembleOptions<string, string> = {
 *   specialists: [optimist, pessimist, pragmatist],
 *   mode: 'free_form',
 *   synthesizer: merge_agent,
 * }
 */
export type EnsembleOptions<P = unknown, O = unknown, I = unknown> = {
  readonly specialists: readonly Step<I, P>[]
  readonly input_schema?: Schema<I>
  readonly output_schema?: Schema<O>
} & (EnsembleStructuredOptions<P, O> | EnsembleFreeFormOptions<O>)

/**
 * Compose an ensemble: fan specialists out in parallel, collect their
 * proposals, then hand the collected output to a synthesizer. When every
 * specialist fails the synthesizer is not invoked and the ensemble
 * returns a `composite_child_failed` wrapping a `schema_violation` that
 * records the empty fan-out.
 *
 * @example
 * const jury = ensemble<string, string>('jury', {
 *   specialists: [optimist, pessimist, pragmatist],
 *   mode: 'free_form',
 *   synthesizer: step<string, string>('merge', async (joined) => `VERDICT:\n${joined}`),
 * })
 */
export const ensemble = <P = unknown, O = unknown, I = unknown>(
  id: string,
  options: EnsembleOptions<P, O, I>
): Step<I, O> => {
  if (options.specialists.length === 0) {
    throw new Error(`ensemble ${id}: needs at least one specialist`)
  }

  const input_schema = (options.input_schema ?? any_schema<I>(`${id}.in`)) as Schema<I>
  const output_schema = (options.output_schema ??
    (options.synthesizer as Step<unknown, O>).output_schema) as Schema<O>

  const fanout = parallel<I>(
    `${id}_fanout`,
    options.specialists as readonly Step<unknown, unknown>[]
  )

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
      config: { primitive: 'ensemble', mode: options.mode },
      children: [
        ...options.specialists.map((s) => s.describe()),
        options.synthesizer.describe(),
      ],
    }),
    run: async (input, ctx): Promise<Result<O>> => {
      const fan_result = await run(fanout, input, ctx)
      if (!fan_result.ok) {
        return err(
          composite_child_failed({
            step_id: id,
            phase: 'run',
            child_id: fanout.id,
            cause: fan_result.error,
          })
        )
      }

      if (options.mode === 'structured') {
        return run_structured_synthesis<P, O>(
          id,
          options as EnsembleOptions<P, O, unknown> & EnsembleStructuredOptions<P, O>,
          fan_result.value,
          ctx
        )
      }
      return run_free_form_synthesis<O>(
        id,
        options as EnsembleOptions<unknown, O, unknown> & EnsembleFreeFormOptions<O>,
        fan_result.value,
        ctx
      )
    },
  }
  return self
}

const run_structured_synthesis = async <P, O>(
  id: string,
  options: EnsembleOptions<P, O, unknown> & EnsembleStructuredOptions<P, O>,
  fan: Readonly<Record<string, Result<unknown>>>,
  ctx: Context
): Promise<Result<O>> => {
  const validate = options.validate_proposal ?? ((v: unknown): Result<P> => ok(v as P))
  const proposals: Record<string, P> = {}
  const failures: Record<string, StepError> = {}
  for (const [child_id, child_result] of Object.entries(fan)) {
    if (!child_result.ok) {
      failures[child_id] = child_result.error
      continue
    }
    const v = validate(child_result.value)
    if (!v.ok) {
      failures[child_id] = v.error
      continue
    }
    proposals[child_id] = v.value
  }

  if (Object.keys(proposals).length === 0) {
    return err(
      composite_child_failed({
        step_id: id,
        phase: 'run',
        child_id: options.synthesizer.id,
        cause: schema_violation({
          step_id: id,
          phase: 'run',
          schema_name: 'ensemble.proposals',
          issues: [
            { path: ['proposals'], message: 'no specialists produced a validated proposal' },
          ],
        }),
      })
    )
  }

  const bundle: EnsembleProposals<P> = { proposals, failures }
  const r = await run(options.synthesizer, bundle, ctx)
  if (!r.ok) {
    return err(
      composite_child_failed({
        step_id: id,
        phase: 'run',
        child_id: options.synthesizer.id,
        cause: r.error,
      })
    )
  }
  return r
}

const run_free_form_synthesis = async <O>(
  id: string,
  options: EnsembleOptions<unknown, O, unknown> & EnsembleFreeFormOptions<O>,
  fan: Readonly<Record<string, Result<unknown>>>,
  ctx: Context
): Promise<Result<O>> => {
  const join = options.join ?? default_join
  const entries: (readonly [string, string])[] = []
  for (const [child_id, child_result] of Object.entries(fan)) {
    if (!child_result.ok) continue
    entries.push([child_id, stringify(child_result.value)])
  }
  if (entries.length === 0) {
    return err(
      composite_child_failed({
        step_id: id,
        phase: 'run',
        child_id: options.synthesizer.id,
        cause: schema_violation({
          step_id: id,
          phase: 'run',
          schema_name: 'ensemble.proposals',
          issues: [{ path: ['proposals'], message: 'no specialists succeeded' }],
        }),
      })
    )
  }
  const joined = join(entries)
  const r = await run(options.synthesizer, joined, ctx)
  if (!r.ok) {
    return err(
      composite_child_failed({
        step_id: id,
        phase: 'run',
        child_id: options.synthesizer.id,
        cause: r.error,
      })
    )
  }
  return r
}

const default_join = (entries: readonly (readonly [string, string])[]): string =>
  entries.map(([id, body]) => `### ${id}\n${body}`).join('\n\n')

const stringify = (v: unknown): string => {
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v) ?? String(v)
  } catch {
    return String(v)
  }
}
