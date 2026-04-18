// workflows-standard's runtime surface must not reach into any harness
// package. Tests may (and do) import from `harness-mock`, but no source file
// under `src/` — excluding tests and `__tests__/` — may import from any
// `harness-*` or `@foundry/harness-*` package. The runtime dep list in
// package.json is asserted separately.

import { describe, expect, test } from 'vitest'
import { readdirSync, readFileSync, type Dirent } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src_root = join(here, '..')
const package_json_path = join(src_root, '..', 'package.json')

const BAD_IMPORT_RE = /from\s+['"](harness-[^'"]+|@foundry\/harness-[^'"]+)['"]/

const SKIP_DIRS = new Set(['node_modules', 'dist', '__tests__'])

const is_runtime_source = (name: string): boolean => {
  if (!name.endsWith('.ts')) return false
  if (name.endsWith('.test.ts')) return false
  if (name.endsWith('.spec.ts')) return false
  return true
}

const visit_entry = (dir: string, entry: Dirent, stack: string[], hits: string[]): void => {
  const p = join(dir, entry.name)
  if (entry.isDirectory()) {
    if (!SKIP_DIRS.has(entry.name)) stack.push(p)
    return
  }
  if (!is_runtime_source(entry.name)) return
  if (BAD_IMPORT_RE.test(readFileSync(p, 'utf8'))) hits.push(p)
}

const collect_bad_imports = (root: string): string[] => {
  const hits: string[] = []
  const stack: string[] = [root]
  while (stack.length > 0) {
    const dir = stack.pop() as string
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      visit_entry(dir, entry, stack, hits)
    }
  }
  return hits
}

describe('workflows-standard dependency direction', () => {
  test('no source file imports from a harness package', () => {
    expect(collect_bad_imports(src_root)).toEqual([])
  })

  test('package.json runtime deps are foundry-core only', () => {
    const pkg = JSON.parse(readFileSync(package_json_path, 'utf8')) as {
      readonly dependencies?: Readonly<Record<string, string>>
    }
    const deps = pkg.dependencies ?? {}
    expect(Object.keys(deps).toSorted()).toEqual(['foundry-core'])
  })
})
