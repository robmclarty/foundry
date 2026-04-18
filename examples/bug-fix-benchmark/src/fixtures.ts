// Loads seeded-bug fixtures from the on-disk `fixtures/` directory. Each
// fixture is a folder containing `buggy.mjs` (the source with the bug) and
// `test.mjs` (a `node:test` file that imports from `./fix.mjs`). The
// benchmark writes the agent's proposed fix to `fix.mjs` in a temp dir
// before running the test.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const FIXTURES_DIR = resolve(THIS_DIR, '..', 'fixtures')

/**
 * Difficulty tier. `trivial` proves the plumbing works; `moderate` seeds
 * edge-case bugs that reward refine_loop's test-output feedback; `hard`
 * seeds multi-failure-mode bugs that reward ensemble diversity. The
 * summary reports pass-rate per (config × tier) so the comparative
 * numbers carry signal instead of clipping at 5/5.
 */
export type Tier = 'trivial' | 'moderate' | 'hard'

type FixtureSpec = {
  readonly name: string
  readonly tier: Tier
}

/**
 * One seeded-bug fixture loaded from disk.
 *
 * @example
 * const f: Fixture = {
 *   name: 'off_by_one',
 *   tier: 'trivial',
 *   buggy_source: 'export const last_n = ...',
 *   test_source: 'import { test } from "node:test"; ...',
 * }
 */
export type Fixture = {
  readonly name: string
  readonly tier: Tier
  readonly buggy_source: string
  readonly test_source: string
}

const FIXTURE_SPECS = [
  { name: 'off_by_one', tier: 'trivial' },
  { name: 'wrong_comparison', tier: 'trivial' },
  { name: 'swapped_args', tier: 'trivial' },
  { name: 'missing_null_guard', tier: 'trivial' },
  { name: 'reduce_accumulator', tier: 'trivial' },
  { name: 'word_count_unicode', tier: 'moderate' },
  { name: 'pad_left', tier: 'moderate' },
  { name: 'parse_duration', tier: 'moderate' },
  { name: 'group_by_key', tier: 'moderate' },
  { name: 'binary_search_insertion', tier: 'moderate' },
  { name: 'memoize_with_ttl', tier: 'hard' },
  { name: 'retry_with_backoff', tier: 'hard' },
  { name: 'event_emitter_once', tier: 'hard' },
] as const satisfies readonly FixtureSpec[]

export type FixtureName = (typeof FIXTURE_SPECS)[number]['name']

/** Load all seeded-bug fixtures off disk, in declaration order. */
export const load_fixtures = (): readonly Fixture[] =>
  FIXTURE_SPECS.map(({ name, tier }) => ({
    name,
    tier,
    buggy_source: readFileSync(resolve(FIXTURES_DIR, name, 'buggy.mjs'), 'utf8'),
    test_source: readFileSync(resolve(FIXTURES_DIR, name, 'test.mjs'), 'utf8'),
  }))
