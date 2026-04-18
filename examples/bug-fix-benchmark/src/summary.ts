// Aggregates per-cell measurements into a printable table + a machine
// -readable JSON blob. One cell per `(fixture, config)` pair.

import type { EngineEvent } from 'foundry-core'

export type ConfigName = 'single-agent' | 'ensemble-3' | 'refine-loop-3'

/**
 * Measurement for a single `(fixture, config)` pair.
 *
 * @example
 * const cell: Cell = {
 *   fixture: 'off_by_one',
 *   config: 'single-agent',
 *   pass: true, tokens: 64, wall_ms: 12, iterations: 1,
 * }
 */
export type Cell = {
  readonly fixture: string
  readonly config: ConfigName
  readonly pass: boolean
  readonly tokens: number
  readonly wall_ms: number
  readonly iterations: number
}

const sum_tokens = (events: readonly EngineEvent[]): number => {
  let total = 0
  for (const e of events) {
    if (e.type !== 'provider') continue
    if (e.event.type === 'usage' && typeof e.event.tokens === 'number') {
      total += e.event.tokens
    }
  }
  return total
}

const count_refine_iterations = (
  events: readonly EngineEvent[],
  loop_step_id: string
): number => {
  let max_iter = 0
  for (const e of events) {
    if (e.type !== 'step_progress' || e.step_id !== loop_step_id) continue
    const iter = e.payload['iteration']
    if (typeof iter === 'number' && iter > max_iter) max_iter = iter
  }
  return max_iter
}

/**
 * Build a Cell from the raw event stream of one workflow run.
 *
 * @example
 * const cell = build_cell({
 *   fixture: 'off_by_one', config: 'refine-loop-3', pass: true,
 *   wall_ms: 812, events, loop_step_id: 'refine_loop_off_by_one',
 * })
 */
export const build_cell = (args: {
  readonly fixture: string
  readonly config: ConfigName
  readonly pass: boolean
  readonly wall_ms: number
  readonly events: readonly EngineEvent[]
  readonly loop_step_id?: string
}): Cell => ({
  fixture: args.fixture,
  config: args.config,
  pass: args.pass,
  tokens: sum_tokens(args.events),
  wall_ms: args.wall_ms,
  iterations: args.loop_step_id
    ? count_refine_iterations(args.events, args.loop_step_id) + 1
    : 1,
})

type AggregateRow = {
  readonly config: ConfigName
  readonly pass_count: number
  readonly total: number
  readonly avg_tokens: number
  readonly avg_wall_ms: number
  readonly avg_iterations: number
}

const aggregate = (cells: readonly Cell[]): readonly AggregateRow[] => {
  const configs: ConfigName[] = ['single-agent', 'ensemble-3', 'refine-loop-3']
  return configs.map((config) => {
    const subset = cells.filter((c) => c.config === config)
    const total = subset.length
    if (total === 0) {
      return { config, pass_count: 0, total: 0, avg_tokens: 0, avg_wall_ms: 0, avg_iterations: 0 }
    }
    const pass_count = subset.filter((c) => c.pass).length
    const avg_tokens = subset.reduce((s, c) => s + c.tokens, 0) / total
    const avg_wall_ms = subset.reduce((s, c) => s + c.wall_ms, 0) / total
    const avg_iterations = subset.reduce((s, c) => s + c.iterations, 0) / total
    return { config, pass_count, total, avg_tokens, avg_wall_ms, avg_iterations }
  })
}

const pad = (s: string, n: number): string => (s.length >= n ? s : s + ' '.repeat(n - s.length))

/** Render a compact ASCII table — one row per configuration. */
export const render_table = (cells: readonly Cell[]): string => {
  const rows = aggregate(cells)
  const header = `${pad('config', 16)} ${pad('pass', 10)} ${pad('avg_tokens', 12)} ${pad('avg_wall_ms', 12)} ${pad('avg_iter', 10)}`
  const lines = [header, '-'.repeat(header.length)]
  for (const r of rows) {
    lines.push(
      `${pad(r.config, 16)} ${pad(`${r.pass_count} / ${r.total}`, 10)} ${pad(
        r.avg_tokens.toFixed(0),
        12
      )} ${pad(r.avg_wall_ms.toFixed(0), 12)} ${pad(r.avg_iterations.toFixed(1), 10)}`
    )
  }
  return lines.join('\n')
}

/** Machine-readable summary blob. Exactly one of these should appear as a
 *  single JSON line on stdout at the end of a benchmark run. */
export const build_summary_json = (cells: readonly Cell[]): string =>
  JSON.stringify({ benchmark_summary: { cells, aggregate: aggregate(cells) } })
