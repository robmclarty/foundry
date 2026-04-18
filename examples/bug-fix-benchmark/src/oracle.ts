// The measurement oracle: given a candidate source string and the fixture's
// test source, write both to a fresh temp dir and run `node --test` on the
// test file. The exit code decides pass/fail; stdout is captured so that
// refine_loop iterations can feed it back to the agent as failure context.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve as resolve_path } from 'node:path'
import { spawn } from 'node:child_process'

/**
 * Outcome of one oracle run.
 *
 * @example
 * const r: OracleResult = { pass: true, stdout: '# tests 3\n# pass 3\n' }
 */
export type OracleResult = {
  readonly pass: boolean
  readonly stdout: string
}

const NODE_TEST_TIMEOUT_MS = 10_000

const strip_code_fences = (raw: string): string => {
  // Agents often wrap answers in ```js ... ``` even when asked not to.
  const fenced = raw.match(/^```(?:\w+)?\n([\s\S]*?)\n```\s*$/)
  return fenced ? (fenced[1] ?? raw) : raw
}

/**
 * Apply a proposed source to a fresh temp directory, then run the fixture's
 * test against it with `node --test`. Resolves to `{ pass, stdout }`; the
 * temp directory is removed on every exit path.
 *
 * @example
 * const r = await apply_and_test('export const last_n = (a, n) => a.slice(-n)', test_src)
 * if (r.pass) console.log('fixed')
 */
export const apply_and_test = async (
  proposed_source: string,
  test_source: string
): Promise<OracleResult> => {
  const source = strip_code_fences(proposed_source)
  const dir = mkdtempSync(resolve_path(tmpdir(), 'foundry-bugfix-'))
  try {
    const fix_path = resolve_path(dir, 'fix.mjs')
    const test_path = resolve_path(dir, 'test.mjs')
    writeFileSync(fix_path, source, 'utf8')
    writeFileSync(test_path, test_source, 'utf8')

    return await new Promise<OracleResult>((resolve) => {
      let settled = false
      const settle = (r: OracleResult): void => {
        if (settled) return
        settled = true
        resolve(r)
      }
      const child = spawn(process.execPath, ['--test', test_path], {
        cwd: dir,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let stdout = ''
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8')
      })
      child.stderr.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8')
      })
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
      }, NODE_TEST_TIMEOUT_MS)
      child.on('close', (code) => {
        clearTimeout(timer)
        settle({ pass: code === 0, stdout })
      })
      child.on('error', (e) => {
        clearTimeout(timer)
        settle({ pass: false, stdout: `${stdout}\nspawn error: ${e.message}` })
      })
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
