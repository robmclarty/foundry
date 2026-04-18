// tools/scaffold/shared.ts
//
// Helpers shared between package.ts and app.ts scaffolders. Kept small and
// obvious; anything too clever here just moves the bug elsewhere.

import { readFile, writeFile, mkdir, cp, stat, rename, readdir } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../..')

const KEBAB_CASE_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

export const assert_kebab_case = (name: string): void => {
  if (!KEBAB_CASE_PATTERN.test(name)) {
    throw new Error(
      `Package name must be lowercase kebab-case (e.g. "my-lib"). Got: "${name}"`
    )
  }
}

export const assert_not_exists = async (path: string): Promise<void> => {
  try {
    await stat(path)
    throw new Error(`Path already exists: ${relative(REPO_ROOT, path)}`)
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return
    throw err
  }
}

export const copy_template = async (
  from: string,
  to: string,
  substitutions: Readonly<Record<string, string>>
): Promise<void> => {
  await mkdir(to, { recursive: true })
  await cp(from, to, { recursive: true })
  await apply_substitutions_recursively(to, substitutions)
  await rename_mts_to_ts_recursively(to)
}

const apply_substitutions_recursively = async (
  dir: string,
  substitutions: Readonly<Record<string, string>>
): Promise<void> => {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await apply_substitutions_recursively(full, substitutions)
      continue
    }
    const text = await readFile(full, 'utf8')
    let updated = text
    for (const [key, value] of Object.entries(substitutions)) {
      updated = updated.replaceAll(key, value)
    }
    if (updated !== text) await writeFile(full, updated, 'utf8')
  }
}

// Templates ship as .mts so they syntax-check as ESM standalone. Scaffolded
// packages live inside "type": "module" packages where plain .ts is fine and
// matches the rest of the repo's idiom — rename on the way out, and rewrite
// any .mts import specifiers to .ts so the scaffolded code resolves.
const rename_mts_to_ts_recursively = async (dir: string): Promise<void> => {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await rename_mts_to_ts_recursively(full)
      continue
    }
    if (entry.name.endsWith('.mts')) {
      const renamed = full.slice(0, -'.mts'.length) + '.ts'
      const text = await readFile(full, 'utf8')
      const rewritten = text
        .replaceAll(".mts'", ".ts'")
        .replaceAll('.mts"', '.ts"')
      if (rewritten !== text) await writeFile(full, rewritten, 'utf8')
      await rename(full, renamed)
    }
  }
}

export const add_tsconfig_reference = async (
  reference_path: string
): Promise<void> => {
  const tsconfig_path = join(REPO_ROOT, 'tsconfig.json')
  const raw = await readFile(tsconfig_path, 'utf8')
  // Local scaffold tool parsing the workspace tsconfig.json — the shape is
  // owned by this repo so the narrow-from-any at the parse boundary is
  // safe enough for a dev-time utility.
  // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
  const config = JSON.parse(raw) as {
    references?: { path: string }[]
    [k: string]: unknown
  }
  const references = config.references ?? []
  if (references.some((r) => r.path === reference_path)) return
  references.push({ path: reference_path })
  references.sort((a, b) => a.path.localeCompare(b.path))
  const next = { ...config, references }
  await writeFile(tsconfig_path, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
}

export const get_template_dir = (kind: 'package-lib' | 'app-node'): string =>
  join(REPO_ROOT, 'templates', kind)

export const get_arg = (argv: readonly string[]): string | undefined => {
  const positional = argv.slice(2).filter((a) => !a.startsWith('--'))
  return positional[0]
}

export const report_and_exit = (
  kind: 'ok' | 'fail',
  message: string,
  next_steps?: readonly string[]
): never => {
  const badge = kind === 'ok' ? '✓' : '✗'
  process.stdout.write(`${badge} ${message}\n`)
  if (next_steps !== undefined && next_steps.length > 0) {
    process.stdout.write(`\nnext steps:\n`)
    for (const step of next_steps) process.stdout.write(`  - ${step}\n`)
  }
  process.exit(kind === 'ok' ? 0 : 1)
}
