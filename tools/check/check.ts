#!/usr/bin/env node
// The one command. Runs typecheck + linters + tests in parallel,
// prints a compact summary, exits non-zero on any failure.
//
// Modes:
//   (default)  fast inner loop: tsc, oxlint, ast-grep, vitest --changed
//   --fast     same as default (alias, for clarity in docs)
//   --full     adds knip --strict, fallow full scan, vitest run (all tests)
//   --json     emit one diagnostic per line as NDJSON; suppress pretty output
//
// Design notes in docs/architecture.md, tools/check/README.md, and ADR 0002.

import { spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { styleText } from 'node:util'

import type { diagnostic } from './diagnostics.ts'
import { format_diagnostic_json, format_diagnostic_pretty } from './diagnostics.ts'
import { PARSERS } from './parsers.ts'

type check_mode = 'fast' | 'full'

type check_task = {
  readonly name: string
  readonly cmd: string
  readonly args: readonly string[]
  readonly required_in: readonly check_mode[]
  readonly quiet_on_success: boolean
  // When true, a non-zero exit or error-severity diagnostics are reported but
  // do not fail the run. Used for experimental/preview analyzers we want to
  // measure in parallel before they become blocking (see ADR 0003).
  readonly non_blocking?: boolean
}

type check_result = {
  readonly name: string
  readonly ok: boolean
  readonly duration_ms: number
  readonly output: string
  readonly exit_code: number
  readonly diagnostics: readonly diagnostic[]
  readonly non_blocking: boolean
}

const TASKS: readonly check_task[] = [
  {
    name: 'typecheck',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'tsc', '--noEmit', '--pretty', 'false'],
    required_in: ['fast', 'full'],
    quiet_on_success: true,
  },
  {
    // Catchall typecheck over the whole repo (templates, packages/config,
    // anything outside the curated root include). The focused `typecheck`
    // task stays the primary gate; this one guards against files drifting
    // out of tsc's view entirely — the category of bug where Zed's LSP
    // shows an error but `pnpm check` is green.
    name: 'typecheck-all',
    cmd: 'pnpm',
    args: [
      '-s',
      'exec',
      'tsc',
      '-p',
      'tsconfig.catchall.json',
      '--noEmit',
      '--pretty',
      'false',
    ],
    required_in: ['fast', 'full'],
    quiet_on_success: true,
  },
  {
    // Parallel, non-blocking. We want the timing signal (tsgo vs tsc) and an
    // early warning when the two compilers disagree, without gating the check
    // on a preview build. Flip to blocking when TS 7 reaches GA.
    name: 'tsgo',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'tsgo', '--noEmit'],
    required_in: ['fast', 'full'],
    quiet_on_success: true,
    non_blocking: true,
  },
  {
    name: 'oxlint',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'oxlint', '--format', 'json'],
    required_in: ['fast', 'full'],
    quiet_on_success: true,
  },
  {
    name: 'ast-grep',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'ast-grep', 'scan', '--error', '--json=stream'],
    required_in: ['fast', 'full'],
    quiet_on_success: true,
  },
  {
    // Verifies the ast-grep rule corpus itself: every rule under
    // tools/ast-grep/rules/ has a paired snapshot test that still matches.
    // Fast (<1s) and catches "rule refactor silently breaks" regressions.
    name: 'ast-grep-test',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'ast-grep', 'test'],
    required_in: ['fast', 'full'],
    quiet_on_success: true,
  },
  {
    name: 'agnix',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'agnix', '.', '--format', 'json'],
    required_in: ['fast', 'full'],
    quiet_on_success: true,
  },
  {
    name: 'markdownlint',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'markdownlint-cli2', '**/*.md'],
    required_in: ['fast', 'full'],
    quiet_on_success: true,
  },
  {
    name: 'vitest',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'vitest', 'run', '--changed', 'HEAD~1', '--reporter', 'dot'],
    required_in: ['fast'],
    quiet_on_success: false,
  },
  {
    name: 'vitest-all',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'vitest', 'run', '--reporter', 'dot'],
    required_in: ['full'],
    quiet_on_success: false,
  },
  {
    name: 'knip',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'knip', '--no-progress', '--reporter', 'json'],
    required_in: ['full'],
    quiet_on_success: true,
  },
  {
    name: 'fallow',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'fallow', '--quiet', '--format', 'json'],
    required_in: ['full'],
    quiet_on_success: true,
  },
  {
    // Type-aware lint via tsgo; preview-stable (oxlint-tsgolint 0.x). Runs in
    // full only — it needs program info, which is slower than a grep-style
    // linter. Gates on failure like tsc.
    name: 'tsgolint',
    cmd: 'pnpm',
    args: ['-s', 'exec', 'tsgolint'],
    required_in: ['full'],
    quiet_on_success: true,
  },
]

const MAX_TASK_NAME_WIDTH = TASKS.reduce((w, t) => Math.max(w, t.name.length), 0)

const run_task = (task: check_task): Promise<check_result> =>
  new Promise((resolve) => {
    const started = performance.now()
    let output = ''
    const child = spawn(task.cmd, [...task.args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    })
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    child.on('close', (code) => {
      const trimmed = output.trim()
      const parser = PARSERS[task.name]
      const diagnostics = parser ? parser(trimmed) : []
      // If the tool exited clean but the parser extracted error-severity
      // diagnostics, treat the task as failing. Some tools (fallow in JSON mode)
      // do not reflect issues in the exit code.
      const has_error = diagnostics.some((d) => d.severity === 'error')
      resolve({
        name: task.name,
        ok: code === 0 && !has_error,
        duration_ms: performance.now() - started,
        output: trimmed,
        exit_code: code ?? -1,
        diagnostics,
        non_blocking: task.non_blocking === true,
      })
    })
    child.on('error', (err) => {
      resolve({
        name: task.name,
        ok: false,
        duration_ms: performance.now() - started,
        output: `failed to spawn ${task.cmd}: ${err.message}`,
        exit_code: -1,
        diagnostics: [],
        non_blocking: task.non_blocking === true,
      })
    })
  })

const format_duration = (ms: number): string => {
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

const pad_right = (s: string, width: number): string =>
  s.length >= width ? s : s + ' '.repeat(width - s.length)

const pick_badge = (result: check_result): string => {
  if (result.ok) return styleText('green', '✓')
  if (result.non_blocking) return styleText('yellow', '!')
  return styleText('red', '✗')
}

const print_task_line = (result: check_result): void => {
  const badge = pick_badge(result)
  const name = pad_right(result.name, MAX_TASK_NAME_WIDTH)
  const duration = styleText('gray', format_duration(result.duration_ms))
  const diag_count = result.diagnostics.length
  const detail = diag_count > 0 ? styleText('gray', `  ${diag_count} diagnostic${diag_count === 1 ? '' : 's'}`) : ''
  const tag = !result.ok && result.non_blocking ? styleText('gray', '  (non-blocking)') : ''
  process.stdout.write(`  ${badge} ${name}  ${duration}${detail}${tag}\n`)
}

const print_failure_detail = (result: check_result): void => {
  const header = styleText('red', `── ${result.name} ${'─'.repeat(Math.max(0, 60 - result.name.length))}`)
  process.stdout.write(`\n${header}\n`)
  if (result.diagnostics.length > 0) {
    for (const d of result.diagnostics) {
      process.stdout.write(`${format_diagnostic_pretty(d)}\n\n`)
    }
    return
  }
  if (result.output) process.stdout.write(`${result.output}\n`)
}

const parse_mode = (argv: readonly string[]): check_mode =>
  argv.includes('--full') ? 'full' : 'fast'

const is_json_mode = (argv: readonly string[]): boolean =>
  argv.includes('--json')

const main_pretty = async (mode: check_mode): Promise<number> => {
  const to_run = TASKS.filter((t) => t.required_in.includes(mode))
  const started = performance.now()
  process.stdout.write(`\n${styleText('bold', 'check')} ${styleText('gray', `(${mode})`)}\n\n`)

  const results = await Promise.all(to_run.map(run_task))

  for (const result of results) print_task_line(result)

  const failures = results.filter((r) => !r.ok && !r.non_blocking)
  const soft_failures = results.filter((r) => !r.ok && r.non_blocking)
  for (const failure of failures) print_failure_detail(failure)
  for (const soft of soft_failures) print_failure_detail(soft)

  const verbose_successes = results.filter(
    (r) => r.ok && r.output !== '' && TASKS.find((t) => t.name === r.name)?.quiet_on_success !== true,
  )
  for (const verbose of verbose_successes) {
    process.stdout.write(
      `\n${styleText('gray', `── ${verbose.name} ─────────`)}\n${verbose.output}\n`,
    )
  }

  const total = performance.now() - started
  const summary =
    failures.length === 0
      ? styleText('green', '✓ all checks passed')
      : styleText('red', `✗ ${failures.length} of ${results.length} failed`)
  process.stdout.write(`\n${summary} ${styleText('gray', `in ${format_duration(total)}`)}\n\n`)

  return failures.length === 0 ? 0 : 1
}

const main_json = async (mode: check_mode): Promise<number> => {
  const to_run = TASKS.filter((t) => t.required_in.includes(mode))
  const results = await Promise.all(to_run.map(run_task))

  for (const result of results) {
    for (const d of result.diagnostics) {
      process.stdout.write(`${format_diagnostic_json(d)}\n`)
    }
  }

  const any_failure = results.some((r) => !r.ok && !r.non_blocking)
  return any_failure ? 1 : 0
}

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2)
  const mode = parse_mode(argv)
  const json = is_json_mode(argv)
  const exit_code = json ? await main_json(mode) : await main_pretty(mode)
  process.exit(exit_code)
}

void main()
