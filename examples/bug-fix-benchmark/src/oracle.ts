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

const FENCE_RE = /```(?:[\w+-]+)?\n?([\s\S]*?)\n?```/g

/**
 * Extract an executable JS source from a raw agent response. Agents are
 * told to return source-only, but synthesizers in particular tend to
 * narrate their choice before emitting the code. The strategy:
 *
 * 1. Scan every ```-fenced block and return the *last* one. Synthesizers
 *    narrate first, code last; proposers rarely fence at all, in which
 *    case this arm is skipped. Long content wins over short, to avoid
 *    accidentally choosing an inline ```value``` in prose.
 * 2. If no fence matches, strip a leading prose paragraph: if the first
 *    non-blank line doesn't look like JS, drop lines until one does.
 *    Heuristic: JS lines start with `import`, `export`, `const`, `let`,
 *    `var`, `function`, `//`, `/*`, or an identifier followed by `=` or `(`.
 * 3. Fall back to the trimmed raw string. `node --test` will surface a
 *    parse error and the refine_loop can iterate on that.
 */
export const extract_source = (raw: string): string => {
  const candidates: string[] = []
  let m: RegExpExecArray | null
  FENCE_RE.lastIndex = 0
  while ((m = FENCE_RE.exec(raw)) !== null) {
    const body = m[1]
    if (typeof body === 'string' && body.trim().length > 0) candidates.push(body)
  }
  if (candidates.length > 0) {
    let best = candidates[candidates.length - 1] ?? ''
    for (const c of candidates) {
      if (c.length > best.length * 2) best = c
    }
    return best
  }

  const lines = raw.split('\n')
  const js_start = /^(?:\s*)(?:import|export|const|let|var|function|\/\/|\/\*|[A-Za-z_$][\w$]*\s*[=(])/
  let first_js = -1
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (line !== undefined && js_start.test(line)) {
      first_js = i
      break
    }
  }
  if (first_js > 0) return lines.slice(first_js).join('\n')

  return raw.trim()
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
  const source = extract_source(proposed_source)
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
