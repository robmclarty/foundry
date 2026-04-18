// Runnable demo: iterative research loop with three specialists.
//
// A gap_analyzer names what is still missing; three specialists (market,
// technical, legal) investigate each reported gap in parallel; a synthesizer
// merges the accumulated findings once the cycle terminates. `research_cycle`
// from `workflows-standard` drives the loop; termination is either `no_gaps`
// (analyzer reports an empty list) or `max_iterations` (hard ceiling → typed
// error).
//
// Each agent is wrapped in a `sequence` of [prompt-builder script → agent →
// (for the gap analyzer) a JSON parser script]. The prompt builders prefix
// role tags so the mock harness can route deterministically.

import {
  agent,
  harness_name,
  make_context,
  run,
  sequence,
  step,
  type EngineEvent,
  type Harness,
  type HarnessName,
  type Step,
} from 'foundry-core'
import { CLAUDE_CODE_HARNESS_NAME, make_claude_code_harness } from 'harness-claude-code'
import { make_mock_harness } from 'harness-mock'
import {
  research_cycle,
  type Finding,
  type GapAnalysis,
  type GapAnalyzerInput,
  type SpecialistInput,
  type SynthesizerInput,
} from 'workflows-standard'
import { sigil_line } from './sigils.ts'

const MOCK_HARNESS = harness_name('mock')
const MOCK_MODEL = 'mock-small'
const CLAUDE_CODE_MODEL = 'claude-haiku-4-5-20251001'
const USE_CLAUDE_CODE = process.env['FOUNDRY_HARNESS'] === 'claude-code'

const GAP_TAG = 'GAP_ANALYZER|'
const SPECIALIST_TAGS = {
  market: 'MARKET_SPECIALIST|',
  technical: 'TECHNICAL_SPECIALIST|',
  legal: 'LEGAL_SPECIALIST|',
} as const
const SYNTH_TAG = 'SYNTHESIZER|'

type WorkflowOptions = {
  readonly harness?: HarnessName
  readonly model?: string
  readonly max_iterations?: number
}

const format_findings = (findings: readonly Finding[]): string =>
  findings.length === 0
    ? '(none yet)'
    : findings
        .map(
          (f) =>
            `- iter ${String(f.iteration)} [${f.specialist_id}] gap "${f.gap}": ${f.body}`
        )
        .join('\n')

const build_gap_analyzer = (
  h: HarnessName,
  model: string,
  max_iterations: number
): Step<GapAnalyzerInput<string>, GapAnalysis> => {
  const prompt = step<GapAnalyzerInput<string>, string>(
    'gap_prompt',
    async ({ query, findings }) => {
      // Iteration count is not in GapAnalyzerInput directly, but every
      // finding carries an iteration index; the current pass is one past
      // the max seen so far (or 0 when there are none).
      const iter =
        findings.length === 0
          ? 0
          : Math.max(...findings.map((f) => f.iteration)) + 1
      return `${GAP_TAG}Question: ${query}\n\nYou are on iteration ${String(iter)} of a hard ceiling of ${String(max_iterations)}. The cycle errors out if gaps are still open at the ceiling, so strongly prefer returning {"gaps": []} once the findings collectively answer the question.\n\nPrior findings (${String(findings.length)}):\n${format_findings(findings)}\n\nList at most THREE gaps that are still genuinely blocking a recommendation. Skip nice-to-haves. Return {"gaps": []} when the findings are sufficient. Respond with ONLY a JSON object of the shape {"gaps": string[]} and nothing else — no prose, no code fences.`
    }
  )
  const analyzer = agent<string, string>({
    id: 'gap_analyzer_agent',
    harness: h,
    model,
    system:
      'You are a research gap analyzer. Your job is to converge on an answer, not to enumerate every possible follow-up. Prefer terminating the cycle over listing marginal gaps. Output ONLY valid JSON of the shape {"gaps": string[]}. No prose, no code fences.',
  })
  const parse_gaps = step<string, GapAnalysis>('gap_parse', async (raw) => {
    const stripped = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/, '')
      .trim()
    try {
      const parsed: unknown = JSON.parse(stripped)
      if (
        parsed !== null &&
        typeof parsed === 'object' &&
        'gaps' in parsed &&
        Array.isArray((parsed as { gaps: unknown }).gaps)
      ) {
        const gaps = (parsed as { gaps: unknown[] }).gaps.filter(
          (g): g is string => typeof g === 'string'
        )
        return { gaps }
      }
    } catch {
      // Fall through to the empty-gaps terminator.
    }
    // Fail-closed: an unparseable analyzer output ends the cycle rather
    // than throwing across the step boundary.
    return { gaps: [] }
  })
  return sequence<GapAnalyzerInput<string>, GapAnalysis>('gap_analyzer', [
    prompt as Step<unknown, unknown>,
    analyzer as Step<unknown, unknown>,
    parse_gaps as Step<unknown, unknown>,
  ])
}

const build_specialist = (
  id: 'market' | 'technical' | 'legal',
  angle: string,
  expertise: string,
  h: HarnessName,
  model: string
): Step<SpecialistInput<string>, string> => {
  const tag = SPECIALIST_TAGS[id]
  const prompt = step<SpecialistInput<string>, string>(
    `${id}_prompt`,
    async ({ query, gap, findings }) =>
      `${tag}You are a ${angle} specialist (${expertise}).\n\nQuestion: ${query}\nAssigned gap: ${gap}\n\nExisting findings (${String(findings.length)}):\n${format_findings(findings)}\n\nYou cannot ask clarifying questions — the user is not in the loop. If the gap hinges on information you don't have, enumerate the 2-3 most plausible scenarios and give a conditional recommendation under each ("if X, then… if Y, then…"). End with a concrete finding, never a request for input. 3-5 sentences. Stay in your lane; do not cover other specialists' angles.`
  )
  const investigator = agent<string, string>({
    id: `${id}_specialist_agent`,
    harness: h,
    model,
    system: `You are a ${angle} specialist focused on ${expertise}. You produce findings, not questions: the user is not available, so you must reason across plausible scenarios and commit to conditional recommendations rather than asking for clarification.`,
  })
  return sequence<SpecialistInput<string>, string>(id, [
    prompt as Step<unknown, unknown>,
    investigator as Step<unknown, unknown>,
  ])
}

const build_synthesizer = (h: HarnessName, model: string): Step<SynthesizerInput<string>, string> => {
  const prompt = step<SynthesizerInput<string>, string>(
    'synth_prompt',
    async ({ query, findings, reason }) =>
      `${SYNTH_TAG}Question: ${query}\nTermination reason: ${reason}\n\nFindings:\n${findings
        .map(
          (f) =>
            `### [iter ${String(f.iteration)}] ${f.specialist_id} on "${f.gap}"\n${f.body}`
        )
        .join('\n\n')}\n\nMerge these into one coherent recommendation (3-5 sentences). Reconcile conflicts explicitly.`
  )
  const synth = agent<string, string>({
    id: 'synthesizer_agent',
    harness: h,
    model,
    system: 'You synthesize specialist findings into a single, decisive recommendation.',
  })
  return sequence<SynthesizerInput<string>, string>('synthesizer', [
    prompt as Step<unknown, unknown>,
    synth as Step<unknown, unknown>,
  ])
}

/**
 * Build the research-cycle workflow. Defaults target the mock harness with
 * a safe iteration ceiling; pass {@link WorkflowOptions} to point at the
 * live Claude Code harness.
 */
export const build_workflow = (opts: WorkflowOptions = {}): Step<string, string> => {
  const h = opts.harness ?? MOCK_HARNESS
  const model = opts.model ?? MOCK_MODEL
  const max_iterations = opts.max_iterations ?? 5

  return research_cycle<string, string>('investigate', {
    gap_analyzer: build_gap_analyzer(h, model, max_iterations),
    specialists: [
      build_specialist('market', 'market research', 'pricing, positioning, demand signals', h, model),
      build_specialist('technical', 'technical analysis', 'feasibility, architecture, risk', h, model),
      build_specialist('legal', 'legal / compliance', 'regulatory exposure, IP, licensing', h, model),
    ],
    synthesizer: build_synthesizer(h, model),
    max_iterations,
  })
}

/**
 * Build a mock harness for the cycle. The gap analyzer is stateful (it has
 * to terminate after a finite number of iterations), so the mock closes over
 * an iteration counter keyed by the number of prior findings named in the
 * prompt.
 */
export const build_mock_harness = (): Harness => {
  // The first pass reports three gaps — one per specialist — so the full
  // fan-out fires in a single iteration. Subsequent passes fall through to
  // the default `[]` terminator. Keying by the findings count is enough to
  // keep the analyzer deterministic without stashing a counter on the
  // closure: the count advances by exactly the number of gaps reported on
  // the prior pass.
  const gaps_by_findings_count: Readonly<Record<number, readonly string[]>> = {
    0: ['pricing comparison', 'technical feasibility', 'regulatory exposure'],
  }
  return make_mock_harness({
    name: 'mock',
    responses: [
      {
        match: (v) => typeof v === 'string' && v.startsWith(GAP_TAG),
        output: (input: unknown) => {
          const prompt = String(input)
          const m = prompt.match(/Prior findings \((\d+)\)/)
          const count = m?.[1] !== undefined ? Number.parseInt(m[1], 10) : 0
          const gaps = gaps_by_findings_count[count] ?? []
          return JSON.stringify({ gaps })
        },
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith(SPECIALIST_TAGS.market),
        output: (input: unknown) => {
          const gap = extract_gap(String(input))
          return `Market: "${gap}" maps to mixed demand signals; comparable SaaS prices cluster 20% below our target.`
        },
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith(SPECIALIST_TAGS.technical),
        output: (input: unknown) => {
          const gap = extract_gap(String(input))
          return `Technical: "${gap}" is feasible on the existing stack; main risk is the event-bus backpressure under fan-out.`
        },
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith(SPECIALIST_TAGS.legal),
        output: (input: unknown) => {
          const gap = extract_gap(String(input))
          return `Legal: "${gap}" is green-lit under current licensing; compliance review recommended before GA.`
        },
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith(SYNTH_TAG),
        output: (input: unknown) => {
          const body = String(input).slice(SYNTH_TAG.length)
          const notes = body.split('\n').filter((line) => line.startsWith('### ')).length
          return `RECOMMENDATION (${String(notes)} findings merged): proceed with phased rollout, gated on the legal review and the fan-out stress test.`
        },
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
    ],
  })
}

const extract_gap = (prompt: string): string => {
  const m = prompt.match(/Assigned gap: ([^\n]+)/)
  return m?.[1] ?? 'unknown'
}

/**
 * Run the workflow end-to-end. Emits each EngineEvent as an NDJSON line,
 * and design-brief status sigils for the human-facing framing lines.
 */
export const run_demo = async (
  input = 'Should we ship the new collaborative-editing feature this quarter?',
  emit: (e: EngineEvent) => void = emit_jsonl,
  write: (line: string) => void = (s) => process.stdout.write(`${s}\n`)
): Promise<void> => {
  write(sigil_line('running', 'investigate: gap analysis \u2192 specialists \u2192 synthesize'))
  const { workflow, harness } = select_runtime()
  const ctx = make_context({ harnesses: [harness], emit })
  const result = await run(workflow, input, ctx)
  if (result.ok) {
    write(sigil_line('success', `investigate complete: ${result.value}`))
  } else {
    write(sigil_line('failure', `investigate failed: ${result.error.kind}`))
    process.exitCode = 1
  }
}

const emit_jsonl = (event: EngineEvent): void => {
  process.stdout.write(`${JSON.stringify(event)}\n`)
}

const select_runtime = (): { workflow: Step<string, string>; harness: Harness } =>
  USE_CLAUDE_CODE
    ? {
        workflow: build_workflow({
          harness: CLAUDE_CODE_HARNESS_NAME,
          model: CLAUDE_CODE_MODEL,
        }),
        harness: make_claude_code_harness(),
      }
    : { workflow: build_workflow(), harness: build_mock_harness() }

const is_main =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  process.argv[1].endsWith('main.ts')

if (is_main) {
  const cli_input =
    process.argv[2] ?? 'Should we ship the new collaborative-editing feature this quarter?'
  await run_demo(cli_input)
}
