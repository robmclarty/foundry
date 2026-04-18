// Mock-mode smoke test for example-bug-fix-benchmark. Runs the full
// benchmark once via the canned-response mock harness and asserts the
// shape of the output — one cell per (fixture, config) pair, every cell
// passes, summary JSON parses, table has tier rows. A second run uses a
// deliberately-broken mock to prove that refine_loop actually iterates
// (not just converges on iter 0) when the initial proposal fails. Real
// quality measurement requires the live harness and is not exercised in
// CI. The benchmark spawns `node --test` per cell, so these tests are
// slower than the rest of the suite — bump the timeout accordingly.

import { beforeAll, describe, expect, test } from 'vitest'
import { make_mock_harness } from 'harness-mock'
import { harness_name } from 'foundry-core'
import {
  build_mock_responses_with_broken_propose,
  build_mock_runtime,
  load_fixtures,
  run_benchmark,
  type Cell,
} from 'example-bug-fix-benchmark'

const EXPECTED_CELL_COUNT = load_fixtures().length * 3
const BENCHMARK_TIMEOUT_MS = 60_000

describe('example-bug-fix-benchmark (mock mode)', () => {
  let cells: readonly Cell[]
  let table: string
  let summary_json: string

  beforeAll(async () => {
    const runtime = build_mock_runtime()
    const result = await run_benchmark(
      runtime,
      () => {
        /* swallow engine events */
      },
      () => {
        /* swallow sigil lines */
      }
    )
    cells = result.cells
    table = result.table
    summary_json = result.summary_json
  }, BENCHMARK_TIMEOUT_MS)

  test('produces one cell per (fixture, config) pair, all passing', () => {
    expect(cells.length).toBe(EXPECTED_CELL_COUNT)
    expect(cells.every((c) => c.pass)).toBe(true)

    const configs = new Set(cells.map((c) => c.config))
    expect(configs).toEqual(new Set(['single-agent', 'ensemble-3', 'refine-loop-3']))

    const fixtures = new Set(cells.map((c) => c.fixture))
    expect(fixtures.size).toBe(load_fixtures().length)
  })

  test('summary JSON is parseable and per-config totals match the cells', () => {
    const parsed = JSON.parse(summary_json) as {
      benchmark_summary: {
        cells: Cell[]
        aggregate: { config: string; tier: string; pass_count: number; total: number }[]
      }
    }
    expect(parsed.benchmark_summary.cells.length).toBe(EXPECTED_CELL_COUNT)

    const per_config_totals = parsed.benchmark_summary.aggregate.filter((r) => r.tier === 'all')
    expect(per_config_totals.length).toBe(3)
    for (const row of per_config_totals) {
      expect(row.pass_count).toBe(row.total)
    }
  })

  test('table has one row per (config × tier) plus an all-tier row per config', () => {
    expect(table).toContain('single-agent')
    expect(table).toContain('ensemble-3')
    expect(table).toContain('refine-loop-3')
    expect(table).toContain('trivial')
    expect(table).toContain('moderate')
    expect(table).toContain('hard')
    expect(table).toContain('all')
  })

  test(
    'refine_loop iterates past iteration 0 when the initial proposal fails',
    async () => {
      const responses = build_mock_responses_with_broken_propose('retry_with_backoff')
      const harness = make_mock_harness({ name: 'mock', responses })
      const runtime = {
        harness,
        build_opts: { harness: harness_name('mock'), model: 'mock-small' },
      }
      const result = await run_benchmark(
        runtime,
        () => {
          /* swallow */
        },
        () => {
          /* swallow */
        }
      )

      const rl_cell = result.cells.find(
        (c) => c.config === 'refine-loop-3' && c.fixture === 'retry_with_backoff'
      )
      expect(rl_cell).toBeDefined()
      expect(rl_cell?.pass).toBe(true)
      expect(rl_cell?.iterations).toBeGreaterThan(1)

      const sa_cell = result.cells.find(
        (c) => c.config === 'single-agent' && c.fixture === 'retry_with_backoff'
      )
      expect(sa_cell?.pass).toBe(false)
    },
    BENCHMARK_TIMEOUT_MS
  )
})
