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
 * One seeded-bug fixture loaded from disk.
 *
 * @example
 * const f: Fixture = {
 *   name: 'off_by_one',
 *   buggy_source: 'export const last_n = ...',
 *   test_source: 'import { test } from "node:test"; ...',
 * }
 */
export type Fixture = {
  readonly name: string
  readonly buggy_source: string
  readonly test_source: string
}

const FIXTURE_NAMES = [
  'off_by_one',
  'wrong_comparison',
  'swapped_args',
  'missing_null_guard',
  'reduce_accumulator',
] as const

export type FixtureName = (typeof FIXTURE_NAMES)[number]

/** Load all seeded-bug fixtures off disk, in declaration order. */
export const load_fixtures = (): readonly Fixture[] =>
  FIXTURE_NAMES.map((name) => ({
    name,
    buggy_source: readFileSync(resolve(FIXTURES_DIR, name, 'buggy.mjs'), 'utf8'),
    test_source: readFileSync(resolve(FIXTURES_DIR, name, 'test.mjs'), 'utf8'),
  }))
