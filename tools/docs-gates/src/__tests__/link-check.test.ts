// Link-check gate: every internal markdown link in the repo must resolve to
// an existing file. We only validate relative links; HTTP(S) links are
// intentionally ignored — this gate is about repo integrity, not reachability.

import { describe, expect, test } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo_root = join(here, '..', '..', '..', '..')

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  'coverage',
  '.turbo',
  '.next',
  '.pnpm-store',
])

const collect_md_files = (root: string): string[] => {
  const out: string[] = []
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (EXCLUDED_DIRS.has(entry.name)) continue
      const p = join(dir, entry.name)
      if (entry.isDirectory()) {
        visit(p)
        continue
      }
      if (entry.name.endsWith('.md')) out.push(p)
    }
  }
  visit(root)
  return out
}

// Match `[text](target)` links in markdown. Non-greedy target lets us stop
// at the first `)` which is fine for repo-internal file links.
const LINK_RE = /\[[^\]]*\]\(([^)]+)\)/g

const is_external = (target: string): boolean =>
  /^(?:https?:|mailto:|ftp:|tel:)/.test(target)

const strip_fragment = (target: string): string => target.replace(/[#?].*$/, '')

type BrokenLink = { file: string; target: string }

// Resolve a single raw link target against the file it appeared in. Returns
// null if the target is external, a bare fragment, or an empty string — any
// of which the link-check should skip — or a BrokenLink record if the path
// does not exist on disk. Broken out of the test body to keep the top-level
// control flow below the fallow complexity ceiling.
const check_link = (
  raw_target: string,
  base: string,
  file_rel: string
): BrokenLink | null => {
  const target = raw_target.trim()
  if (!target) return null
  if (is_external(target)) return null
  if (target.startsWith('#')) return null
  const stripped = strip_fragment(target)
  const abs = isAbsolute(stripped)
    ? join(repo_root, stripped.replace(/^\//, ''))
    : resolve(base, stripped)
  if (!existsSync(abs)) return { file: file_rel, target }
  const st = statSync(abs)
  // Directories and files both count as resolved; anything else (broken
  // symlink, device node, etc.) is broken.
  if (!st.isDirectory() && !st.isFile()) return { file: file_rel, target }
  return null
}

describe('link-check gate', () => {
  test('every internal markdown link resolves to an existing path', () => {
    const broken: BrokenLink[] = []
    for (const file of collect_md_files(repo_root)) {
      const body = readFileSync(file, 'utf8')
      const base = dirname(file)
      const file_rel = relative(repo_root, file)
      for (const match of body.matchAll(LINK_RE)) {
        const result = check_link(match[1] ?? '', base, file_rel)
        if (result !== null) broken.push(result)
      }
    }
    const formatted = broken.map((b) => `${b.file} -> ${b.target}`)
    expect(formatted).toEqual([])
  })
})
