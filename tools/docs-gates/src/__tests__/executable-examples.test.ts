// Executable-examples gate: every fenced code block tagged `ts` or `sh`
// under `README.md`, `packages/*/README.md`, `examples/*/README.md`, and
// `docs/contracts/*.md` is either validated or explicitly marked `ignore`.
//
// `ts` fences without `ignore` are wrapped in an async IIFE module and
// typechecked with `tsc --noEmit` against a dedicated project config that
// resolves workspace packages. A fence compiling cleanly is the signal
// that the example is well-typed and refers to real, current API.
//
// `sh` fences are checked for bash syntax (`bash -n`). They typically
// describe invocation patterns and are not executed.

import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { execSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo_root = join(here, '..', '..', '..', '..')
const gates_root = join(here, '..', '..')
const ts_work_dir = join(gates_root, 'tmp-examples', 'ts')
const sh_work_dir = join(gates_root, 'tmp-examples', 'sh')

const readdir_or_empty = (path: string): string[] => {
  try {
    return readdirSync(path)
  } catch {
    return []
  }
}

const FENCE_SOURCES = [
  join(repo_root, 'README.md'),
  ...readdir_or_empty(join(repo_root, 'packages')).map((pkg) =>
    join(repo_root, 'packages', pkg, 'README.md')
  ),
  ...readdir_or_empty(join(repo_root, 'examples')).map((ex) =>
    join(repo_root, 'examples', ex, 'README.md')
  ),
  ...readdir_or_empty(join(repo_root, 'docs', 'contracts')).map((f) =>
    join(repo_root, 'docs', 'contracts', f)
  ),
].filter((p) => existsSync(p))

type Fence = {
  readonly source_file: string
  readonly language: 'ts' | 'sh'
  readonly body: string
  readonly ignored: boolean
  readonly index: number
}

const FENCE_RE = /^```(ts|sh)(?:\s+(ignore))?\n([\s\S]*?)\n```/gm

const extract_fences = (markdown_path: string): Fence[] => {
  const body = readFileSync(markdown_path, 'utf8')
  const fences: Fence[] = []
  let i = 0
  for (const match of body.matchAll(FENCE_RE)) {
    const language = match[1] as 'ts' | 'sh'
    const ignored = match[2] === 'ignore'
    const fence_body = match[3] ?? ''
    fences.push({
      source_file: relative(repo_root, markdown_path),
      language,
      body: fence_body,
      ignored,
      index: i,
    })
    i += 1
  }
  return fences
}

const sanitise = (p: string): string =>
  p.replace(/[^a-z0-9]+/gi, '_').toLowerCase()

// Split a TS fence body into (top-level imports, remainder) so the imports
// can be hoisted above the async IIFE wrapper. `import` and `import type`
// must appear at the top of the module; everything else goes inside.
const split_imports = (body: string): { imports: string; rest: string } => {
  const imports: string[] = []
  const rest: string[] = []
  const lines = body.split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (/^\s*import\b/.test(line)) {
      const buf: string[] = []
      // Consume a (possibly multi-line) import until we see a line ending
      // in `;`, `'`, or `"`.
      while (i < lines.length) {
        const cur = lines[i] ?? ''
        buf.push(cur)
        const trimmed = cur.trimEnd()
        if (/[;'"]$/.test(trimmed) || /^\s*}\s*from\s+['"][^'"]+['"]\s*;?\s*$/.test(cur)) {
          i += 1
          break
        }
        i += 1
      }
      imports.push(buf.join('\n'))
      continue
    }
    rest.push(line)
    i += 1
  }
  return { imports: imports.join('\n'), rest: rest.join('\n') }
}

const wrap_ts_fence = (body: string): string => {
  const { imports, rest } = split_imports(body)
  return `/* eslint-disable */\n${imports}\nexport const __run = async (): Promise<void> => {\n${rest}\n}\n`
}

beforeAll(() => {
  rmSync(join(gates_root, 'tmp-examples'), { recursive: true, force: true })
  mkdirSync(ts_work_dir, { recursive: true })
  mkdirSync(sh_work_dir, { recursive: true })
  writeFileSync(
    join(ts_work_dir, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2023',
          lib: ['ES2023'],
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
          allowImportingTsExtensions: true,
          esModuleInterop: true,
          skipLibCheck: true,
          types: ['node'],
          exactOptionalPropertyTypes: true,
          forceConsistentCasingInFileNames: true,
        },
        include: ['./*.ts'],
      },
      null,
      2
    )
  )
})

afterAll(() => {
  rmSync(join(gates_root, 'tmp-examples'), { recursive: true, force: true })
})

describe('executable-examples gate', () => {
  const all_fences = FENCE_SOURCES.flatMap(extract_fences)

  test('at least one ts fence is present somewhere', () => {
    expect(all_fences.some((f) => f.language === 'ts')).toBe(true)
  })

  test('every ts fence typechecks or is marked ignore', () => {
    const fences = all_fences.filter((f) => f.language === 'ts' && !f.ignored)
    for (const fence of fences) {
      const stem = `${sanitise(fence.source_file)}_${fence.index}`
      writeFileSync(join(ts_work_dir, `${stem}.ts`), wrap_ts_fence(fence.body))
    }
    try {
      execSync('pnpm exec tsc --noEmit -p .', {
        cwd: ts_work_dir,
        stdio: 'pipe',
      })
    } catch (err) {
      const e = err as { stdout?: Buffer; stderr?: Buffer }
      const out = (e.stdout?.toString() ?? '') + (e.stderr?.toString() ?? '')
      expect(out).toBe('')
    }
  })

  test('every sh fence is syntactically valid bash or marked ignore', () => {
    const fences = all_fences.filter((f) => f.language === 'sh' && !f.ignored)
    const failures: string[] = []
    for (const fence of fences) {
      const stem = `${sanitise(fence.source_file)}_${fence.index}`
      const path = join(sh_work_dir, `${stem}.sh`)
      writeFileSync(path, fence.body)
      try {
        execSync(`bash -n ${JSON.stringify(path)}`, { stdio: 'pipe' })
      } catch (err) {
        const e = err as { stdout?: Buffer; stderr?: Buffer }
        failures.push(
          `${fence.source_file} fence ${fence.index}: ${
            e.stderr?.toString() ?? e.stdout?.toString() ?? 'bash -n failed'
          }`
        )
      }
    }
    expect(failures).toEqual([])
  })
})
