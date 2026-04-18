// Classifiers for CLI-side failure signatures. When the subprocess writes
// a recognisable line to stderr, the harness surfaces an actionable
// `harness_unavailable` error instead of a generic `provider_error`.
//
// Both classifiers look for substring patterns because the exact stderr
// wording varies between CLI versions; we match on tokens that have been
// stable across releases.

/**
 * Signatures the Claude Code CLI emits when the installed binary is not
 * signed in. Matching is case-insensitive and substring-based because the
 * wording drifts between releases.
 *
 * @example
 * if (is_auth_failure(stderr_text)) { ... }
 */
export const AUTH_FAILURE_SIGNATURES: readonly string[] = [
  'not logged in',
  'please log in',
  'run `claude /login`',
  'authentication required',
  'unauthenticated',
  'login required',
]

/**
 * Returns true when the provided stderr text looks like a Claude Code
 * authentication failure. Deliberately matches on the first hit so the
 * caller can surface a single clean `HarnessUnavailable`.
 *
 * @example
 * if (is_auth_failure('Error: not logged in. run `claude /login`.')) {
 *   return err(harness_unavailable({ ..., reason: 'not logged in' }))
 * }
 */
export const is_auth_failure = (stderr: string): boolean => {
  const lower = stderr.toLowerCase()
  return AUTH_FAILURE_SIGNATURES.some((sig) => lower.includes(sig))
}

/**
 * Returns true when the provided error describes the `claude` binary being
 * absent from PATH. Covers both the Node-shaped `ENOENT` error and a
 * stringified form, so the harness can detect it whether it came from
 * `child_process.spawn`'s `'error'` event or from a test stub.
 *
 * @example
 * child.once('error', (err) => { if (is_missing_cli(err)) ... })
 */
export const is_missing_cli = (cause: unknown): boolean => {
  if (cause instanceof Error) {
    const code = (cause as Error & { code?: string }).code
    if (code === 'ENOENT') return true
    return cause.message.includes('ENOENT')
  }
  if (typeof cause === 'string') return cause.includes('ENOENT')
  if (typeof cause === 'object' && cause !== null) {
    const code = (cause as { code?: unknown }).code
    if (typeof code === 'string' && code === 'ENOENT') return true
  }
  return false
}

/**
 * Human-readable message explaining how to recover from a missing CLI.
 * Centralised here so every code path that surfaces `HarnessUnavailable`
 * speaks the same way.
 *
 * @example
 * return err(harness_unavailable({ ..., reason: MISSING_CLI_MESSAGE }))
 */
export const MISSING_CLI_MESSAGE =
  'Claude Code CLI not found on PATH. Install it (https://claude.com/claude-code), then run `claude /login` to authenticate.'

/**
 * Human-readable message explaining how to recover from an unauthenticated
 * CLI. Centralised alongside {@link MISSING_CLI_MESSAGE}.
 *
 * @example
 * return err(harness_unavailable({ ..., reason: NOT_LOGGED_IN_MESSAGE }))
 */
export const NOT_LOGGED_IN_MESSAGE =
  'Claude Code CLI is not logged in. Run `claude /login` and retry.'
