// Doc-sync gate: every top-level exported symbol under `packages/*/src/`
// must carry a JSDoc block that contains an `@example` fence. We walk each
// package's src tree (skipping tests and dist), identify exported names via
// a light-weight regex scan, then for each one confirm that a preceding
// block comment contains `@example`.
//
// We intentionally do not chase cross-package re-exports: foundry-core's
// own scan covers `with_feedback`, and `workflows-standard`'s re-export of
// it therefore needs no JSDoc on the re-export line.

import { describe, expect, test } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo_root = join(here, '..', '..', '..', '..')
const packages_root = join(repo_root, 'packages')

const PACKAGES = [
  'foundry-core',
  'harness-mock',
  'harness-claude-code',
  'workflows-standard',
]

type Finding = { file: string; name: string }

// Collect every `.ts` source file under src/ (excluding __tests__ and *.test.ts).
const walk_ts_sources = (root: string): string[] => {
  const out: string[] = []
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (['node_modules', 'dist', '__tests__'].includes(entry.name)) continue
        visit(p)
        continue
      }
      if (!entry.name.endsWith('.ts')) continue
      if (entry.name.endsWith('.test.ts') || entry.name.endsWith('.spec.ts')) continue
      out.push(p)
    }
  }
  visit(root)
  return out
}

// Match the declaration forms we actually use across the repo. Covers
// `export const name`, `export function name`, `export type name`,
// `export interface name`, `export async function name`. Line-anchored.
const EXPORT_RE =
  /^export\s+(?:async\s+)?(?:const|function|type|interface|class|enum|let|var)\s+(\w+)/gm

// Find the JSDoc block immediately preceding the export on line `line_idx`.
// Returns the block body (without the surrounding `/**` `*/`), or null.
const preceding_jsdoc = (
  lines: readonly string[],
  line_idx: number
): string | null => {
  let i = line_idx - 1
  // Skip blank lines that may sit between the jsdoc and the export.
  while (i >= 0 && lines[i]?.trim() === '') i -= 1
  if (i < 0) return null
  if (!(lines[i] ?? '').trimEnd().endsWith('*/')) return null
  const end = i
  while (i >= 0 && !(lines[i] ?? '').trimStart().startsWith('/**')) i -= 1
  if (i < 0) return null
  return lines.slice(i, end + 1).join('\n')
}

const scan_package = (pkg: string): Finding[] => {
  const src = join(packages_root, pkg, 'src')
  if (!statSync(src).isDirectory()) return []
  const missing: Finding[] = []
  for (const file of walk_ts_sources(src)) {
    const body = readFileSync(file, 'utf8')
    const lines = body.split('\n')
    for (const match of body.matchAll(EXPORT_RE)) {
      const name = match[1]
      if (!name) continue
      // Find which line this match starts on.
      const prefix = body.slice(0, match.index ?? 0)
      const line_idx = prefix.split('\n').length - 1
      const jsdoc = preceding_jsdoc(lines, line_idx)
      if (jsdoc === null) {
        missing.push({ file: relative(repo_root, file), name })
        continue
      }
      if (!/@example\b/.test(jsdoc)) {
        missing.push({ file: relative(repo_root, file), name })
      }
    }
  }
  return missing
}

describe('doc-sync gate', () => {
  for (const pkg of PACKAGES) {
    test(`${pkg}: every exported symbol carries a JSDoc block with an @example`, () => {
      const missing = scan_package(pkg)
      // Produce a readable diff on failure rather than a huge object dump.
      const formatted = missing.map((m) => `${m.file} :: ${m.name}`)
      expect(formatted).toEqual([])
    })
  }
})
