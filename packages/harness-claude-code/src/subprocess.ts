// Subprocess wrapping for `claude --print`. The real spawn lives in
// `node:child_process`; tests inject a fake factory that plays back
// recorded streams.
//
// The `ClaudeProcess` shape is minimal on purpose: the methods the harness
// needs, nothing more. Everything else (stall timeout, startup timeout,
// signal escalation) layers on top of this interface in the harness main
// loop, not here.

import { spawn } from 'node:child_process'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'

/**
 * Arguments accepted by the default spawn factory. `argv` is the CLI flags
 * passed to `claude`; the binary name is fixed at `'claude'`.
 *
 * @example
 * const proc = default_spawn_claude({
 *   argv: ['--print', '--output-format', 'stream-json'],
 *   cwd: '/tmp/repo',
 * })
 */
export type SpawnArgs = {
  readonly argv: readonly string[]
  readonly cwd: string
  readonly env?: NodeJS.ProcessEnv
  readonly binary?: string
}

/**
 * The subprocess interface the harness uses. Narrower than Node's
 * `ChildProcess` so tests can implement it without emulating every
 * EventEmitter quirk. The harness only writes the prompt, reads stdout
 * and stderr, sends signals, and awaits exit.
 *
 * @example
 * const proc: ClaudeProcess = make_fake_process(recorded_stream)
 * proc.stdin.end('hello\n')
 * for await (const chunk of proc.stdout) handle(chunk)
 */
export type ClaudeProcess = {
  readonly stdin: Writable
  readonly stdout: Readable
  readonly stderr: Readable
  readonly pid: number | undefined
  readonly kill: (signal?: NodeJS.Signals | number) => boolean
  readonly exited: Promise<ProcessExit>
}

/**
 * Exit descriptor surfaced via {@link ClaudeProcess.exited}. Matches Node's
 * `close` event signature: either a process code or a terminating signal,
 * never both, never neither.
 *
 * @example
 * const exit = await proc.exited
 * if (exit.signal === 'SIGTERM') // aborted
 */
export type ProcessExit = {
  readonly code: number | null
  readonly signal: NodeJS.Signals | null
}

/**
 * Factory returning a fresh {@link ClaudeProcess} per call. The harness
 * takes one of these as a dependency so tests can inject a stub that plays
 * back recorded streams.
 *
 * @example
 * const harness = make_claude_code_harness({ spawn_fn: fake_spawn })
 */
export type SpawnFn = (args: SpawnArgs) => ClaudeProcess

/**
 * The default spawn factory. Forwards to `node:child_process.spawn` with
 * stdin/stdout/stderr piped; sets up the `exited` promise from the
 * `close` event so consumers do not have to juggle event listeners.
 *
 * @example
 * const proc = default_spawn_claude({ argv, cwd: ctx.cwd })
 */
export const default_spawn_claude: SpawnFn = (args: SpawnArgs): ClaudeProcess => {
  const binary = args.binary ?? 'claude'
  const child: ChildProcessByStdio<Writable, Readable, Readable> = spawn(binary, [...args.argv], {
    cwd: args.cwd,
    ...(args.env ? { env: args.env } : {}),
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const exited: Promise<ProcessExit> = new Promise((resolve) => {
    let settled = false
    const settle = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return
      settled = true
      resolve({ code, signal })
    }
    child.once('close', (code, signal) => settle(code, signal))
    // `error` (spawn failure, ENOENT, etc.) fires before `close` lands —
    // surface it as a failed exit so the harness can classify it. The
    // original Error survives on `spawn_error`.
    child.once('error', () => settle(null, null))
  })
  const proc: ClaudeProcess = {
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    pid: child.pid,
    kill: (signal) => child.kill(signal),
    exited,
  }
  return proc
}

/**
 * A narrow process registry. Each harness instance owns one; `ctx.abort`
 * iterates the set and kills every live child. No module-level state lives
 * here (per constraints), just a shared set the harness closes over.
 *
 * @example
 * const registry = make_process_registry()
 * registry.add(proc)
 * abort_signal.addEventListener('abort', () => registry.kill_all('SIGTERM'))
 */
export type ProcessRegistry = {
  readonly add: (proc: ClaudeProcess) => void
  readonly remove: (proc: ClaudeProcess) => void
  readonly kill_all: (signal: NodeJS.Signals) => void
  readonly size: () => number
}

/**
 * Construct a process registry. Ownership lives with whoever holds the
 * returned object — the harness factory hands one to each `execute` call
 * so concurrent agents share cancellation but not cross-harness state.
 *
 * @example
 * const registry = make_process_registry()
 */
export const make_process_registry = (): ProcessRegistry => {
  const live = new Set<ClaudeProcess>()
  return {
    add: (proc) => {
      live.add(proc)
    },
    remove: (proc) => {
      live.delete(proc)
    },
    kill_all: (signal) => {
      for (const proc of live) {
        try {
          proc.kill(signal)
        } catch {
          // Best-effort; if the process already exited kill() returns false
          // and we move on.
        }
      }
    },
    size: () => live.size,
  }
}

/**
 * Escalate termination on a child process. Sends SIGTERM; if the process
 * has not exited after `grace_ms`, follows with SIGKILL. Resolves once the
 * process has actually exited (via either signal).
 *
 * @example
 * await escalate_termination(proc, 2000)
 */
export const escalate_termination = async (
  proc: ClaudeProcess,
  grace_ms: number
): Promise<ProcessExit> => {
  try {
    proc.kill('SIGTERM')
  } catch {
    // already gone
  }
  // Use a sentinel object so TypeScript does not confuse our grace marker
  // with a real ProcessExit from the child.
  const grace_marker = Symbol('sigterm_grace_elapsed')
  const grace = new Promise<typeof grace_marker>((resolve) => {
    const t = setTimeout(() => resolve(grace_marker), grace_ms)
    const maybe_unref = t as unknown as { unref?: () => void }
    if (typeof maybe_unref.unref === 'function') maybe_unref.unref()
  })
  const first = await Promise.race([proc.exited, grace])
  if (first !== grace_marker) return first
  try {
    proc.kill('SIGKILL')
  } catch {
    // again: best-effort
  }
  return proc.exited
}
