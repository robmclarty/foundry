// `research_cycle(id, { gap_analyzer, specialists, synthesizer, max_iterations })`
// — iterative research: the gap analyzer names what is missing, specialists
// investigate each gap in parallel, the synthesizer merges new findings with
// the accumulated set, and the cycle repeats. Findings are a growing readonly
// list; a prior iteration's findings are never overwritten.

import type { Step, StepDescriptor, Context } from 'foundry-core'
import type { Result } from 'foundry-core'
import {
  any_schema,
  composite_child_failed,
  err,
  ok,
  run,
  schema_violation,
  step_id,
  type Schema,
} from 'foundry-core'

/**
 * A single research finding, keyed by the specialist that produced it.
 * The research cycle appends findings across iterations; a finding from
 * iteration 0 is still present on iteration N.
 *
 * @example
 * const f: Finding = {
 *   iteration: 0,
 *   specialist_id: 'market',
 *   gap: 'pricing comparison',
 *   body: 'Competitor A prices 40% above us; B prices 10% below.',
 * }
 */
export type Finding = {
  readonly iteration: number
  readonly specialist_id: string
  readonly gap: string
  readonly body: string
}

/**
 * Output of the {@link research_cycle} gap analyzer. An empty `gaps` array
 * terminates the cycle early with `reason: 'no_gaps'`; otherwise the
 * specialists run against the listed gaps.
 *
 * @example
 * const analysis: GapAnalysis = { gaps: ['pricing', 'market size'] }
 */
export type GapAnalysis = {
  readonly gaps: readonly string[]
}

/**
 * Input seen by the gap analyzer on every pass. `findings` is the
 * accumulated output of every prior specialist run.
 *
 * @example
 * const input: GapAnalyzerInput<string> = {
 *   query: 'go/no-go on launch',
 *   findings: [],
 * }
 */
export type GapAnalyzerInput<Q> = {
  readonly query: Q
  readonly findings: readonly Finding[]
}

/**
 * Input seen by a specialist on each iteration. `query` is the caller's
 * original input; `gap` is the specific gap this specialist was dispatched
 * to address; `findings` is everything learned so far.
 *
 * @example
 * const input: SpecialistInput<string> = {
 *   query: 'launch decision',
 *   gap: 'pricing comparison',
 *   findings: [],
 * }
 */
export type SpecialistInput<Q> = {
  readonly query: Q
  readonly gap: string
  readonly findings: readonly Finding[]
}

/**
 * Input seen by the synthesizer once the cycle terminates. `query` is the
 * caller's original input; `findings` is the full accumulated set; `reason`
 * explains why the cycle stopped.
 *
 * @example
 * const input: SynthesizerInput<string> = {
 *   query: 'launch decision',
 *   findings: [{ iteration: 0, specialist_id: 'a', gap: 'x', body: '...' }],
 *   reason: 'no_gaps',
 * }
 */
export type SynthesizerInput<Q> = {
  readonly query: Q
  readonly findings: readonly Finding[]
  readonly reason: 'no_gaps' | 'max_iterations'
}

/**
 * Options accepted by {@link research_cycle}. Specialists are dispatched
 * against the reported gaps on every iteration (round-robin across
 * specialists when there are more gaps than specialists). Findings carry
 * forward across iterations.
 *
 * @example
 * const options: ResearchCycleOptions<string, string> = {
 *   gap_analyzer,
 *   specialists: [market_researcher, technical_analyst],
 *   synthesizer,
 *   max_iterations: 3,
 * }
 */
export type ResearchCycleOptions<Q, O> = {
  readonly gap_analyzer: Step<GapAnalyzerInput<Q>, GapAnalysis>
  readonly specialists: readonly Step<SpecialistInput<Q>, string>[]
  readonly synthesizer: Step<SynthesizerInput<Q>, O>
  readonly max_iterations: number
  readonly input_schema?: Schema<Q>
  readonly output_schema?: Schema<O>
}

/**
 * Compose an iterative research cycle. The gap analyzer names what is
 * missing; specialists investigate each gap; the synthesizer consumes the
 * accumulated findings once the cycle terminates (on `no_gaps` or
 * `max_iterations`). Exceeding `max_iterations` while gaps remain produces
 * `composite_child_failed` wrapping a `schema_violation`.
 *
 * @example
 * const cycle = research_cycle<string, string>('investigate', {
 *   gap_analyzer,
 *   specialists: [market, technical],
 *   synthesizer,
 *   max_iterations: 3,
 * })
 */
export const research_cycle = <Q = unknown, O = unknown>(
  id: string,
  options: ResearchCycleOptions<Q, O>
): Step<Q, O> => {
  if (options.specialists.length === 0) {
    throw new Error(`research_cycle ${id}: needs at least one specialist`)
  }
  const input_schema = (options.input_schema ?? any_schema<Q>(`${id}.in`)) as Schema<Q>
  const output_schema = (options.output_schema ??
    options.synthesizer.output_schema) as Schema<O>

  const self: Step<Q, O> = {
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
        primitive: 'research_cycle',
        max_iterations: options.max_iterations,
      },
      children: [
        options.gap_analyzer.describe(),
        ...options.specialists.map((s) => s.describe()),
        options.synthesizer.describe(),
      ],
    }),
    run: async (query, ctx): Promise<Result<O>> => {
      const findings: Finding[] = []
      let iteration = 0
      let termination: 'no_gaps' | 'max_iterations'
      for (;;) {
        const gap_r = await run(
          options.gap_analyzer,
          { query, findings: as_readonly(findings) },
          ctx
        )
        if (!gap_r.ok) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.gap_analyzer.id,
              cause: gap_r.error,
            })
          )
        }
        const gaps = gap_r.value.gaps

        if (gaps.length === 0) {
          termination = 'no_gaps'
          ctx.emit({
            type: 'step_progress',
            step_id: id,
            ts: Date.now(),
            payload: { iteration, termination, findings_total: findings.length },
          })
          break
        }

        if (iteration >= options.max_iterations) {
          termination = 'max_iterations'
          ctx.emit({
            type: 'step_progress',
            step_id: id,
            ts: Date.now(),
            payload: { iteration, termination, findings_total: findings.length },
          })
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.gap_analyzer.id,
              cause: schema_violation({
                step_id: id,
                phase: 'run',
                schema_name: 'research_cycle.max_iterations',
                issues: [
                  {
                    path: ['max_iterations'],
                    message: `research cycle hit max_iterations=${options.max_iterations} with gaps still open: ${gaps.join(', ')}`,
                  },
                ],
              }),
            })
          )
        }

        ctx.emit({
          type: 'step_progress',
          step_id: id,
          ts: Date.now(),
          payload: { iteration, gaps_open: gaps.length, findings_total: findings.length },
        })

        const iter_findings = await investigate_gaps<Q>(
          options.specialists,
          query,
          gaps,
          iteration,
          as_readonly(findings),
          ctx
        )
        // `investigate_gaps` runs children via Promise.allSettled semantics;
        // an empty findings array means every specialist failed this pass.
        if (iter_findings.length === 0) {
          return err(
            composite_child_failed({
              step_id: id,
              phase: 'run',
              child_id: options.specialists[0]?.id ?? id,
              cause: schema_violation({
                step_id: id,
                phase: 'run',
                schema_name: 'research_cycle.specialists',
                issues: [
                  {
                    path: ['specialists'],
                    message: `every specialist failed on iteration ${iteration}`,
                  },
                ],
              }),
            })
          )
        }
        findings.push(...iter_findings)
        iteration += 1
      }

      const synth_input: SynthesizerInput<Q> = {
        query,
        findings: as_readonly(findings),
        reason: termination,
      }
      const synth_r = await run(options.synthesizer, synth_input, ctx)
      if (!synth_r.ok) {
        return err(
          composite_child_failed({
            step_id: id,
            phase: 'run',
            child_id: options.synthesizer.id,
            cause: synth_r.error,
          })
        )
      }
      return ok(synth_r.value)
    },
  }
  return self
}

const investigate_gaps = async <Q>(
  specialists: readonly Step<SpecialistInput<Q>, string>[],
  query: Q,
  gaps: readonly string[],
  iteration: number,
  findings_so_far: readonly Finding[],
  ctx: Context
): Promise<Finding[]> => {
  const assignments = gaps.map((gap, i) => {
    const specialist = specialists[i % specialists.length]
    // Specialist list is non-empty (validated at construction), so this is
    // defensive-only; a missing specialist here would be a bug.
    if (!specialist) throw new Error('research_cycle: specialist list became empty at runtime')
    return { specialist, gap }
  })

  // Settle all specialist runs in parallel. We don't reach for the
  // `parallel` primitive here because it allocates a fresh descriptor tree;
  // driving `run` directly is equivalent and keeps the engine's step-start /
  // step-end events flowing.
  const settled = await Promise.allSettled(
    assignments.map(async ({ specialist, gap }) => {
      const r = await run(
        specialist,
        { query, gap, findings: findings_so_far },
        ctx
      )
      if (!r.ok) return null
      const finding: Finding = {
        iteration,
        specialist_id: specialist.id,
        gap,
        body: r.value,
      }
      return finding
    })
  )
  const out: Finding[] = []
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) out.push(s.value)
  }
  return out
}

const as_readonly = <T>(arr: readonly T[]): readonly T[] => arr
