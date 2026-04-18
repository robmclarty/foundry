// Runnable demo: worker drafts, evaluator critiques, worker revises on a
// failed verdict. Uses `adversarial` from `workflows-standard`.
//
// The mock harness routes requests by input prefix (`DRAFT:` for worker,
// `JUDGE:` for evaluator). On the first pass the evaluator fails the draft
// with feedback; the adversarial composite threads the feedback into the
// worker, which produces a revised draft the evaluator then passes.

import {
  agent,
  harness_name,
  make_context,
  run,
  sequence,
  step,
  type EngineEvent,
  type Step,
} from 'foundry-core'
import { make_mock_harness } from 'harness-mock'
import {
  adversarial,
  type AdversarialEvaluatorInput,
  type AdversarialVerdict,
  type AdversarialWorkerInput,
} from 'workflows-standard'
import { sigil_line } from './sigils.ts'

const MOCK_HARNESS = harness_name('mock')

/**
 * Build a Step<string, string> that drafts a paragraph, has an evaluator
 * judge it, and — on a failed verdict — re-runs the drafter with the
 * evaluator's feedback threaded through.
 */
export const build_workflow = (): Step<string, string> => {
  // Worker: tag input with DRAFT: so the mock harness can match.
  const worker_tag = step<AdversarialWorkerInput<string>, string>(
    'worker_tag',
    async ({ input, feedback }) =>
      feedback ? `DRAFT(revise):${input}||${feedback}` : `DRAFT:${input}`
  )
  const worker_agent = agent<string, string>({
    id: 'writer',
    harness: MOCK_HARNESS,
    model: 'mock-small',
    system: 'Draft a one-paragraph summary.',
  })
  const worker_children: readonly Step<unknown, unknown>[] = [
    worker_tag as Step<unknown, unknown>,
    worker_agent as Step<unknown, unknown>,
  ]
  const worker = sequence<AdversarialWorkerInput<string>, string>(
    'worker',
    worker_children
  )

  // Evaluator: tag input with JUDGE:, ask the agent, then classify the
  // verdict string the mock returns.
  const eval_tag = step<AdversarialEvaluatorInput<string, string>, string>(
    'evaluator_tag',
    async ({ input, output }) => `JUDGE:${input}||${output}`
  )
  const eval_agent = agent<string, string>({
    id: 'judge',
    harness: MOCK_HARNESS,
    model: 'mock-small',
    system: 'Judge the draft. Return PASS or FAIL: <reason>.',
  })
  const eval_classify = step<string, AdversarialVerdict>(
    'evaluator_classify',
    async (verdict_raw) =>
      verdict_raw.startsWith('PASS')
        ? { verdict: 'pass' }
        : { verdict: 'fail', feedback: verdict_raw.replace(/^FAIL:\s*/, '') }
  )
  const evaluator_children: readonly Step<unknown, unknown>[] = [
    eval_tag as Step<unknown, unknown>,
    eval_agent as Step<unknown, unknown>,
    eval_classify as Step<unknown, unknown>,
  ]
  const evaluator = sequence<
    AdversarialEvaluatorInput<string, string>,
    AdversarialVerdict
  >('evaluator', evaluator_children)

  return adversarial<string, string>('reviewed_summary', {
    worker,
    evaluator,
    max_retries: 3,
  })
}

/**
 * Build a mock harness: the writer returns a hedged draft on first pass and
 * a tighter one on revision; the judge fails the first draft, passes the
 * second.
 */
export const build_mock_harness = () => {
  let judge_calls = 0
  return make_mock_harness({
    name: 'mock',
    responses: [
      {
        match: (v) => typeof v === 'string' && v.startsWith('DRAFT(revise):'),
        output: () => 'Foundry composes agent workflows from a small primitive set.',
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith('DRAFT:'),
        output: () =>
          'Foundry may perhaps be described as sort of a compositional framework.',
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith('JUDGE:'),
        output: () => {
          judge_calls += 1
          return judge_calls === 1
            ? 'FAIL: hedged, imprecise verbs'
            : 'PASS'
        },
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
    ],
  })
}

/**
 * Run the adversarial workflow end-to-end. Writes design-brief-styled status
 * lines via `write`; each engine event as an NDJSON line via `emit`.
 *
 * @example
 * const events = []
 * const lines = []
 * await run_demo('draft', (e) => events.push(e), (l) => lines.push(l))
 */
export const run_demo = async (
  input = 'Foundry, the compositional framework for agentic workflows.',
  emit: (e: EngineEvent) => void = emit_jsonl,
  write: (line: string) => void = (s) => process.stdout.write(`${s}\n`)
): Promise<void> => {
  write(sigil_line('running', 'reviewed_summary: drafting, judging, revising'))
  const workflow = build_workflow()
  const ctx = make_context({
    harnesses: [build_mock_harness()],
    emit,
  })
  const result = await run(workflow, input, ctx)
  if (result.ok) {
    write(sigil_line('success', `reviewed_summary complete: ${result.value}`))
  } else {
    write(sigil_line('failure', `reviewed_summary failed: ${result.error.kind}`))
    process.exitCode = 1
  }
}

const emit_jsonl = (event: EngineEvent): void => {
  process.stdout.write(`${JSON.stringify(event)}\n`)
}

const is_main =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  process.argv[1].endsWith('main.ts')

if (is_main) {
  const cli_input =
    process.argv[2] ?? 'Foundry, the compositional framework for agentic workflows.'
  await run_demo(cli_input)
}
