// Runnable benchmark: for every seeded fixture, runs three workflow
// configurations (single-agent, ensemble-3, refine-loop-3) against the
// selected harness and aggregates a pass-rate / tokens / wall-time /
// iterations summary. Uses the same `FOUNDRY_HARNESS=claude-code` toggle
// as `examples/single-agent/src/main.ts` so the same code path is
// exercised in mock mode (smoke test) and live mode (quality measurement).

import {
  harness_name,
  make_context,
  run,
  type EngineEvent,
  type Harness,
  type Step,
} from 'foundry-core'
import { CLAUDE_CODE_HARNESS_NAME, make_claude_code_harness } from 'harness-claude-code'
import { make_mock_harness } from 'harness-mock'
import { apply_and_test } from './oracle.ts'
import { load_fixtures, type Fixture } from './fixtures.ts'
import { build_mock_responses } from './mock_responses.ts'
import { build_single_agent, type ConfigBuildOptions } from './configs/single_agent.ts'
import { build_ensemble_3 } from './configs/ensemble.ts'
import { build_refine_loop_3, MAX_ITERATIONS } from './configs/refine_loop.ts'
import {
  build_cell,
  build_summary_json,
  render_table,
  type Cell,
  type ConfigName,
} from './summary.ts'
import { sigil_line } from './sigils.ts'

const MOCK_HARNESS_NAME = harness_name('mock')
const MOCK_MODEL = 'mock-small'
const CLAUDE_CODE_MODEL_HAIKU = 'claude-haiku-4-5-20251001'
const CLAUDE_CODE_MODEL_OPUS = 'claude-opus-4-7'
const USE_CLAUDE_CODE = process.env['FOUNDRY_HARNESS'] === 'claude-code'
const CLAUDE_CODE_MODEL =
  process.env['FOUNDRY_BENCHMARK_MODEL'] === 'opus'
    ? CLAUDE_CODE_MODEL_OPUS
    : CLAUDE_CODE_MODEL_HAIKU

type Runtime = {
  readonly harness: Harness
  readonly build_opts: ConfigBuildOptions
}

const select_runtime = (): Runtime =>
  USE_CLAUDE_CODE
    ? {
        harness: make_claude_code_harness(),
        build_opts: { harness: CLAUDE_CODE_HARNESS_NAME, model: CLAUDE_CODE_MODEL },
      }
    : {
        harness: make_mock_harness({ name: 'mock', responses: build_mock_responses() }),
        build_opts: { harness: MOCK_HARNESS_NAME, model: MOCK_MODEL },
      }

type ConfigSpec = {
  readonly name: ConfigName
  readonly build: (fixture: Fixture, opts: ConfigBuildOptions) => Step<string, string>
  readonly loop_step_id?: (fixture: Fixture) => string
}

const CONFIGS: readonly ConfigSpec[] = [
  { name: 'single-agent', build: build_single_agent },
  { name: 'ensemble-3', build: build_ensemble_3 },
  {
    name: 'refine-loop-3',
    build: build_refine_loop_3,
    loop_step_id: (fixture) => `refine_loop_${fixture.name}`,
  },
]

const run_cell = async (
  fixture: Fixture,
  config: ConfigSpec,
  runtime: Runtime,
  emit: (event: EngineEvent) => void,
  write: (line: string) => void
): Promise<Cell> => {
  const events: EngineEvent[] = []
  const ctx = make_context({
    harnesses: [runtime.harness],
    emit: (e) => {
      events.push(e)
      emit(e)
    },
  })
  const workflow = config.build(fixture, runtime.build_opts)
  write(sigil_line('running', `${config.name} \u2192 ${fixture.name}`))
  const t0 = Date.now()
  const result = await run(workflow, fixture.name, ctx)
  const wall_ms = Date.now() - t0

  let pass = false
  if (result.ok) {
    const oracle = await apply_and_test(result.value, fixture.test_source)
    pass = oracle.pass
  }
  write(
    sigil_line(
      pass ? 'success' : 'failure',
      `${config.name} \u2192 ${fixture.name}: ${pass ? 'pass' : 'fail'}`
    )
  )
  return build_cell({
    fixture: fixture.name,
    tier: fixture.tier,
    config: config.name,
    pass,
    wall_ms,
    events,
    ...(config.loop_step_id ? { loop_step_id: config.loop_step_id(fixture) } : {}),
  })
}

/**
 * Run the full benchmark. Every `(fixture × config)` cell is executed and
 * its result rendered as one sigil line. Returns the collected cells plus
 * the rendered table + JSON summary. Streams engine events to `emit`
 * (NDJSON on stdout by default) and status lines to `write`.
 */
export const run_benchmark = async (
  runtime_override?: Runtime,
  emit: (event: EngineEvent) => void = emit_jsonl,
  write: (line: string) => void = (s) => process.stdout.write(`${s}\n`)
): Promise<{
  readonly cells: readonly Cell[]
  readonly table: string
  readonly summary_json: string
}> => {
  const runtime = runtime_override ?? select_runtime()
  const fixtures = load_fixtures()
  write(
    sigil_line(
      'running',
      `bug-fix-benchmark: ${fixtures.length} fixtures \u00d7 ${CONFIGS.length} configs (refine_loop max_iterations=${MAX_ITERATIONS})`
    )
  )

  const cells: Cell[] = []
  for (const fixture of fixtures) {
    for (const config of CONFIGS) {
      cells.push(await run_cell(fixture, config, runtime, emit, write))
    }
  }
  const table = render_table(cells)
  const summary_json = build_summary_json(cells)
  write(sigil_line('success', 'bug-fix-benchmark complete:'))
  write(table)
  write(summary_json)
  return { cells, table, summary_json }
}

const emit_jsonl = (event: EngineEvent): void => {
  process.stdout.write(`${JSON.stringify(event)}\n`)
}

/** Build a default mock Runtime for use by tests. */
export const build_mock_runtime = (): Runtime => ({
  harness: make_mock_harness({ name: 'mock', responses: build_mock_responses() }),
  build_opts: { harness: MOCK_HARNESS_NAME, model: MOCK_MODEL },
})

export type { Cell, ConfigName } from './summary.ts'
export type { Fixture, FixtureName, Tier } from './fixtures.ts'
export { load_fixtures } from './fixtures.ts'
export { extract_source } from './oracle.ts'
export { build_mock_responses_with_broken_propose } from './mock_responses.ts'

const is_main =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  process.argv[1].endsWith('main.ts')

if (is_main) {
  await run_benchmark()
}
