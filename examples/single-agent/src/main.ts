// Runnable demo: script → agent → script, against the mock harness.
//
// The workflow takes a raw string, normalizes it, asks a mock "summarizer"
// agent for a one-sentence summary, and then stamps the result with a fixed
// suffix. Engine events stream to stdout as NDJSON so the output is both
// human-readable and machine-parseable.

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
import { sigil_line } from './sigils.ts'

const MOCK_HARNESS = harness_name('mock')
const MOCK_MODEL = 'mock-small'
const CLAUDE_CODE_MODEL = 'claude-haiku-4-5-20251001'
const USE_CLAUDE_CODE = process.env['FOUNDRY_HARNESS'] === 'claude-code'

type WorkflowOptions = {
  readonly harness?: HarnessName
  readonly model?: string
}

/**
 * Build the workflow. Returns a Step<string, string> whose run method,
 * when invoked via the engine, executes the three child steps in order.
 */
export const build_workflow = (opts: WorkflowOptions = {}): Step<string, string> => {
  const harness = opts.harness ?? MOCK_HARNESS
  const model = opts.model ?? MOCK_MODEL

  const normalize = step<string, string>('normalize', async (raw) => raw.trim().toLowerCase())

  const summarize = agent<string, string>({
    id: 'summarize',
    harness,
    model,
    system: 'Summarize the user input in one sentence.',
  })

  const stamp = step<string, string>('stamp', async (summary) => `SUMMARY: ${summary}`)

  return sequence<string, string>('single_agent_demo', [normalize, summarize, stamp])
}

/**
 * Build a mock harness with the canned response the demo agent expects.
 */
export const build_mock_harness = () =>
  make_mock_harness({
    name: 'mock',
    responses: [
      {
        // Match anything — the normalizer has already lowercased the input.
        match: () => true,
        output: (input: unknown) =>
          `The user said: "${String(input)}". (mock-summarized in one sentence.)`,
        events: [
          { type: 'message_start' },
          { type: 'content_block_delta', text: 'The user said: ...' },
          { type: 'message_stop', reason: 'end_turn' },
          { type: 'usage', tokens: 7 },
        ],
      },
    ],
  })

/**
 * Run the workflow end-to-end against a mock harness. Returns the final
 * workflow Result. Emits each EngineEvent as one JSON line on stdout
 * (unless `emit` is overridden).
 */
export const run_demo = async (
  input = 'HELLO, Foundry!',
  emit: (e: EngineEvent) => void = emit_jsonl,
  write: (line: string) => void = (s) => process.stdout.write(`${s}\n`)
): Promise<void> => {
  write(sigil_line('running', 'single_agent_demo: normalize \u2192 summarize \u2192 stamp'))
  const { workflow, harness } = select_runtime()
  const ctx = make_context({
    harnesses: [harness],
    emit,
  })
  const result = await run(workflow, input, ctx)
  if (result.ok) {
    write(sigil_line('success', `single_agent_demo complete: ${result.value}`))
  } else {
    write(sigil_line('failure', `single_agent_demo failed: ${result.error.kind}`))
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

// Node runs the file directly via `pnpm --filter example-single-agent start`.
// The `process.argv[1]` check keeps vitest imports from triggering the
// side-effecting run.
const is_main =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  process.argv[1].endsWith('main.ts')

if (is_main) {
  const cli_input = process.argv[2] ?? 'HELLO, Foundry!'
  await run_demo(cli_input)
}
