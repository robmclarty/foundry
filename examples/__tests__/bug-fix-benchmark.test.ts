// Mock-mode smoke test for example-bug-fix-benchmark. Runs every cell via
// the canned-response mock harness and asserts the benchmark produces a
// well-formed summary — one cell per (fixture, config) pair, every cell
// passes, and the trailing JSON line parses. Real measurement requires
// the live harness and is not exercised in CI.

import { describe, expect, test } from 'vitest'
import {
  build_mock_runtime,
  run_benchmark,
  type Cell,
} from 'example-bug-fix-benchmark'

describe('example-bug-fix-benchmark (mock mode)', () => {
  test('produces one cell per (fixture, config) pair, all passing', async () => {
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
    expect(result.cells.length).toBe(15)
    expect(result.cells.every((c: Cell) => c.pass)).toBe(true)

    const configs = new Set(result.cells.map((c) => c.config))
    expect(configs).toEqual(new Set(['single-agent', 'ensemble-3', 'refine-loop-3']))

    const fixtures = new Set(result.cells.map((c) => c.fixture))
    expect(fixtures.size).toBe(5)
  })

  test('summary JSON is parseable and matches the cell array', async () => {
    const runtime = build_mock_runtime()
    const result = await run_benchmark(
      runtime,
      () => {
        /* swallow */
      },
      () => {
        /* swallow */
      }
    )
    const parsed = JSON.parse(result.summary_json) as {
      benchmark_summary: { cells: Cell[]; aggregate: { config: string; pass_count: number; total: number }[] }
    }
    expect(parsed.benchmark_summary.cells.length).toBe(15)
    expect(parsed.benchmark_summary.aggregate.length).toBe(3)
    for (const row of parsed.benchmark_summary.aggregate) {
      expect(row.pass_count).toBe(row.total)
    }
  })

  test('table has one row per configuration', async () => {
    const runtime = build_mock_runtime()
    const result = await run_benchmark(
      runtime,
      () => {
        /* swallow */
      },
      () => {
        /* swallow */
      }
    )
    expect(result.table).toContain('single-agent')
    expect(result.table).toContain('ensemble-3')
    expect(result.table).toContain('refine-loop-3')
  })
})
