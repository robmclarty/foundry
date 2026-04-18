// Runnable demo: three specialists fan out in parallel, then a synthesizer
// merges their free-form outputs. Uses `ensemble` from `workflows-standard`.
//
// The mock harness routes agents by input prefix (`STRUCTURE:`, `CLARITY:`,
// `TONE:`, `MERGE:`), so each specialist is a two-step sequence: a tagger
// step prefixes the draft, then the agent consumes it. Engine events are
// streamed as NDJSON on stdout, and human-facing lines carry design-brief
// status sigils.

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
import { ensemble } from 'workflows-standard'
import { sigil_line } from './sigils.ts'

const MOCK_HARNESS = harness_name('mock')

const prefixed_specialist = (
  id: string,
  prefix: string
): Step<string, string> => {
  const tagger = step<string, string>(`${id}_tag`, async (draft) => `${prefix}${draft}`)
  const reviewer = agent<string, string>({
    id: `${id}_agent`,
    harness: MOCK_HARNESS,
    model: 'mock-small',
    system: `Critique the ${id} of the draft in one sentence.`,
  })
  const children: readonly Step<unknown, unknown>[] = [
    tagger as Step<unknown, unknown>,
    reviewer as Step<unknown, unknown>,
  ]
  return sequence<string, string>(id, children)
}

/**
 * Build a Step<string, string> that fans three reviewer agents out against
 * the mock harness and then merges their proposals through a synthesizer
 * agent in free-form mode.
 */
export const build_workflow = (): Step<string, string> => {
  const specialists = [
    prefixed_specialist('structure', 'STRUCTURE:'),
    prefixed_specialist('clarity', 'CLARITY:'),
    prefixed_specialist('tone', 'TONE:'),
  ]

  const synth_tagger = step<string, string>(
    'synth_tag',
    async (joined) => `MERGE:${joined}`
  )
  const synth_agent = agent<string, string>({
    id: 'synthesizer_agent',
    harness: MOCK_HARNESS,
    model: 'mock-small',
    system: 'Merge the specialists\u2019 feedback into one recommendation.',
  })
  const synthesizer_children: readonly Step<unknown, unknown>[] = [
    synth_tagger as Step<unknown, unknown>,
    synth_agent as Step<unknown, unknown>,
  ]
  const synthesizer = sequence<string, string>('synthesizer', synthesizer_children)

  return ensemble<string, string, string>('review_panel', {
    specialists,
    mode: 'free_form',
    synthesizer,
  })
}

/**
 * Build a mock harness with one response per tagged prefix. Since
 * specialists run in parallel but all share the mock, deterministic
 * routing by input prefix keeps the demo's output stable.
 */
export const build_mock_harness = () =>
  make_mock_harness({
    name: 'mock',
    responses: [
      {
        match: (v) => typeof v === 'string' && v.startsWith('STRUCTURE:'),
        output: () => 'Structure: split the middle paragraph.',
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith('CLARITY:'),
        output: () => 'Clarity: define the term "harness" on first use.',
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith('TONE:'),
        output: () => 'Tone: tighten the opener; it reads as hedged.',
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
      {
        match: (v) => typeof v === 'string' && v.startsWith('MERGE:'),
        output: (input: unknown) => {
          // The default free-form joiner labels each specialist's block
          // with `### <id>`, so counting those headers gives one note per
          // specialist.
          const body = String(input).slice('MERGE:'.length)
          const notes = body.split('\n').filter((line) => line.startsWith('### '))
          return `RECOMMENDATION(${notes.length} notes): revise per panel.`
        },
        events: [{ type: 'message_stop', reason: 'end_turn' }],
      },
    ],
  })

/**
 * Run the ensemble workflow end-to-end. Writes design-brief-styled status
 * lines via `write`, and each engine event as an NDJSON line via `emit`.
 *
 * @example
 * const events = []
 * const lines = []
 * await run_demo('draft text', (e) => events.push(e), (l) => lines.push(l))
 */
export const run_demo = async (
  input = 'Foundry is a compositional framework for agentic workflows.',
  emit: (e: EngineEvent) => void = emit_jsonl,
  write: (line: string) => void = (s) => process.stdout.write(`${s}\n`)
): Promise<void> => {
  write(sigil_line('running', 'review_panel: fanning out specialists'))
  const workflow = build_workflow()
  const ctx = make_context({
    harnesses: [build_mock_harness()],
    emit,
  })
  const result = await run(workflow, input, ctx)
  if (result.ok) {
    write(sigil_line('success', `review_panel complete: ${result.value}`))
  } else {
    write(sigil_line('failure', `review_panel failed: ${result.error.kind}`))
    process.exitCode = 1
  }
}

const emit_jsonl = (event: EngineEvent): void => {
  process.stdout.write(`${JSON.stringify(event)}\n`)
}

// Allow `pnpm --filter example-ensemble-synth start` to execute the module.
const is_main =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  process.argv[1].endsWith('main.ts')

if (is_main) {
  const cli_input =
    process.argv[2] ?? 'Foundry is a compositional framework for agentic workflows.'
  await run_demo(cli_input)
}
