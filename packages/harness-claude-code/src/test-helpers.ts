// Test-only helpers. Kept colocated with the source so test authors have
// them at hand, but not re-exported from the package entry; the file name
// flags that consumers of `harness-claude-code` should not import from
// here outside tests.

import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'

import type { ClaudeProcess, ProcessExit, SpawnArgs, SpawnFn } from './subprocess.ts'

/**
 * Chunk-or-line-or-Buffer the fake stdout can be fed with. A string is
 * written as one chunk; an array of strings is written as separate chunks
 * (after optional delays set elsewhere); a Buffer is written verbatim.
 *
 * @example
 * const chunks: StdoutChunk[] = ['{"type":"system"}\n', '{"type":"result"}\n']
 */
export type StdoutChunk = string | Uint8Array

/**
 * Fake spawn factory recording the invocation args and returning a
 * {@link ClaudeProcess} driven by caller-provided stdout/stderr chunks.
 * Stdin writes are captured verbatim so tests can assert the harness
 * posted the expected tool-result messages.
 *
 * @example
 * const fake = make_fake_spawn({
 *   stdout_chunks: ['{"type":"result","result":"hi","usage":{"input_tokens":1,"output_tokens":1}}\n'],
 *   exit: { code: 0, signal: null },
 * })
 * const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
 */
export type FakeSpawnScript = {
  readonly stdout_chunks?: readonly StdoutChunk[]
  readonly stderr_chunks?: readonly StdoutChunk[]
  readonly exit?: ProcessExit
  readonly throw_synchronously?: unknown
  /** Delay (ms) between emitting each stdout chunk. */
  readonly chunk_delay_ms?: number
  /** Delay (ms) before emitting the first stdout chunk. */
  readonly startup_delay_ms?: number
  /** If true, respond to tool_result messages on stdin by emitting more chunks. */
  readonly on_tool_result?: (chunk: string) => readonly StdoutChunk[] | undefined
  /** If set, simulate a process that exits only after SIGTERM/SIGKILL. */
  readonly respect_signals?: boolean
  /** Grace period (ms) between SIGTERM arrival and signaled exit; default 0. */
  readonly sigterm_grace_ms?: number
  /** If true, ignore SIGTERM entirely (test SIGKILL escalation). */
  readonly ignore_sigterm?: boolean
}

/**
 * Record of one fake spawn call. Exposes the argv/cwd the harness used and
 * the list of stdin writes the test can assert against.
 *
 * @example
 * const call = fake.calls[0]
 * expect(call.args.argv).toContain('--print')
 */
export type FakeSpawnCall = {
  readonly args: SpawnArgs
  readonly stdin_writes: string[]
  readonly proc: ClaudeProcess
  readonly signals_received: (NodeJS.Signals | number)[]
}

/**
 * Build a fake spawn factory configured by a script. Returns the SpawnFn
 * and a `calls` array recording every invocation.
 *
 * @example
 * const fake = make_fake_spawn(script)
 * make_claude_code_harness({ spawn_fn: fake.spawn })
 */
export const make_fake_spawn = (
  script: FakeSpawnScript
): {
  spawn: SpawnFn
  calls: FakeSpawnCall[]
} => {
  const calls: FakeSpawnCall[] = []

  const spawn: SpawnFn = (args) => {
    if (script.throw_synchronously !== undefined) {
      throw script.throw_synchronously
    }
    const call = build_fake_process(args, script)
    calls.push(call)
    return call.proc
  }

  return { spawn, calls }
}

const build_fake_process = (args: SpawnArgs, script: FakeSpawnScript): FakeSpawnCall => {
  const stdin_writes: string[] = []
  const signals_received: (NodeJS.Signals | number)[] = []

  // Stdin: capture writes for assertion; also let the script react.
  const stdin = new Writable({
    write(chunk, _encoding, callback): void {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8')
      stdin_writes.push(text)
      if (script.on_tool_result) {
        const extra = script.on_tool_result(text)
        if (extra) {
          push_stdout_chunks(extra, stdout, 0)
        }
      }
      callback()
    },
  })

  // Stdout and stderr as passthrough Readables we push into.
  const stdout = new Readable({ read(): void {} })
  const stderr = new Readable({ read(): void {} })

  // Schedule scripted chunks after startup delay.
  const startup = script.startup_delay_ms ?? 0
  const chunk_delay = script.chunk_delay_ms ?? 0
  const stdout_chunks = script.stdout_chunks ?? []
  const stderr_chunks = script.stderr_chunks ?? []
  const has_on_tool_result = script.on_tool_result !== undefined

  const exit_emitter = new EventEmitter()
  let exit_resolved: ProcessExit | undefined

  const exited = new Promise<ProcessExit>((resolve) => {
    exit_emitter.once('exit', (e: ProcessExit) => {
      exit_resolved = e
      resolve(e)
    })
  })

  const emit_exit = (): void => {
    if (exit_resolved) return
    stdout.push(null)
    stderr.push(null)
    const exit = script.exit ?? { code: 0, signal: null }
    exit_emitter.emit('exit', exit)
  }

  // Push chunks after `startup` ms. When `chunk_delay == 0` push every
  // initial chunk synchronously in one tick — this avoids the race where
  // per-chunk setTimeouts interleave with the harness's reading and an
  // exit timer fires before the final chunks arrive. A non-zero chunk
  // delay keeps the sequential path (stall-timeout test relies on it).
  const scheduler = setTimeout(() => {
    if (chunk_delay === 0) {
      for (const chunk of stdout_chunks) {
        stdout.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk))
      }
      for (const chunk of stderr_chunks) {
        stderr.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk))
      }
      if (!script.respect_signals) {
        // If a tool_result handler is registered, the harness may still
        // push follow-up chunks synchronously from stdin writes; defer the
        // exit one microtask so those land first.
        if (has_on_tool_result) {
          queueMicrotask(() => {
            // Give subsequent pushes a few more ticks.
            const exit_timer = setTimeout(emit_exit, 20)
            const maybe_unref3 = exit_timer as unknown as { unref?: () => void }
            if (typeof maybe_unref3.unref === 'function') maybe_unref3.unref()
          })
        } else {
          emit_exit()
        }
      }
    } else {
      push_stdout_chunks(stdout_chunks, stdout, chunk_delay)
      push_stdout_chunks(stderr_chunks, stderr, chunk_delay)
      if (!script.respect_signals) {
        const trailing =
          chunk_delay * Math.max(stdout_chunks.length, stderr_chunks.length) + 20
        const exit_timer = setTimeout(emit_exit, trailing)
        const maybe_unref2 = exit_timer as unknown as { unref?: () => void }
        if (typeof maybe_unref2.unref === 'function') maybe_unref2.unref()
      }
    }
  }, startup)
  const maybe_unref = scheduler as unknown as { unref?: () => void }
  if (typeof maybe_unref.unref === 'function') maybe_unref.unref()

  const kill = (signal?: NodeJS.Signals | number): boolean => {
    const sig = signal ?? 'SIGTERM'
    signals_received.push(sig)
    if (exit_resolved) return false
    if (script.respect_signals) {
      if (sig === 'SIGTERM' && script.ignore_sigterm) {
        return true
      }
      const grace = sig === 'SIGTERM' ? (script.sigterm_grace_ms ?? 0) : 0
      setTimeout(() => {
        if (exit_resolved) return
        stdout.push(null)
        stderr.push(null)
        exit_emitter.emit('exit', {
          code: null,
          signal: typeof sig === 'string' ? (sig as NodeJS.Signals) : 'SIGTERM',
        })
      }, grace)
    } else {
      // Fire immediately.
      setTimeout(() => {
        if (exit_resolved) return
        stdout.push(null)
        stderr.push(null)
        exit_emitter.emit('exit', {
          code: null,
          signal: typeof sig === 'string' ? (sig as NodeJS.Signals) : 'SIGTERM',
        })
      }, 0)
    }
    return true
  }

  const proc: ClaudeProcess = {
    stdin,
    stdout,
    stderr,
    pid: 99999,
    kill,
    exited,
  }

  return { args, stdin_writes, proc, signals_received }
}

const push_stdout_chunks = (
  chunks: readonly StdoutChunk[],
  stream: Readable,
  delay_ms: number
): void => {
  if (delay_ms === 0) {
    for (const chunk of chunks) {
      stream.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk))
    }
    return
  }
  let offset = 0
  for (const chunk of chunks) {
    const t = setTimeout(
      () => stream.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk)),
      offset
    )
    const maybe_unref = t as unknown as { unref?: () => void }
    if (typeof maybe_unref.unref === 'function') maybe_unref.unref()
    offset += delay_ms
  }
}

/**
 * Load a recorded fixture file as an array of stdout chunks — one per
 * JSON line — preserving the trailing newline on each so the stream
 * parser reconstructs identical events.
 *
 * @example
 * const chunks = read_fixture_chunks('basic-echo')
 * make_fake_spawn({ stdout_chunks: chunks, exit: { code: 0, signal: null } })
 */
export const read_fixture_chunks = (name: string): readonly string[] => {
  const here = dirname(fileURLToPath(import.meta.url))
  const file = join(here, 'fixtures', `${name}.ndjson`)
  const raw = readFileSync(file, 'utf8')
  const lines = raw.split('\n').filter((l) => l.length > 0)
  return lines.map((l) => `${l}\n`)
}
