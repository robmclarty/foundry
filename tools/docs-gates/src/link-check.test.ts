// Link-check gate: every internal markdown link in the repo must resolve to
// an existing file. We only validate relative links; HTTP(S) links are
// intentionally ignored — this gate is about repo integrity, not reachability.

import { describe, expect, test } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo_root = join(here, '..', '..', '..')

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

describe('link-check gate', () => {
  test('every internal markdown link resolves to an existing path', () => {
    const broken: BrokenLink[] = []
    for (const file of collect_md_files(repo_root)) {
      const body = readFileSync(file, 'utf8')
      const base = dirname(file)
      for (const match of body.matchAll(LINK_RE)) {
        const raw_target = (match[1] ?? '').trim()
        if (!raw_target) continue
        if (is_external(raw_target)) continue
        if (raw_target.startsWith('#')) continue
        const target = strip_fragment(raw_target)
        const abs = isAbsolute(target)
          ? join(repo_root, target.replace(/^\//, ''))
          : resolve(base, target)
        if (!existsSync(abs)) {
          broken.push({ file: relative(repo_root, file), target: raw_target })
          continue
        }
        // If the target is a directory, treat it as resolved — GitHub's
        // markdown rendering does the same.
        const st = statSync(abs)
        if (!st.isDirectory() && !st.isFile()) {
          broken.push({ file: relative(repo_root, file), target: raw_target })
        }
      }
    }
    const formatted = broken.map((b) => `${b.file} -> ${b.target}`)
    expect(formatted).toEqual([])
  })
})
