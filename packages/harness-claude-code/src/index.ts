// Public entry for the Claude Code harness. Exports the factory, the
// canonical harness name, and a small surface area of types tests and
// integrations need. Everything else stays internal.

import type { Harness } from 'foundry-core'

export {
  CLAUDE_CODE_HARNESS_NAME,
  make_claude_code_harness,
  type ClaudeCodeHarnessOptions,
} from './harness.ts'
export { CLAUDE_CODE_CAPABILITIES, CLAUDE_CODE_BUILTIN_TOOLS } from './capabilities.ts'
export {
  MISSING_CLI_MESSAGE,
  NOT_LOGGED_IN_MESSAGE,
  AUTH_FAILURE_SIGNATURES,
} from './error-detect.ts'
export type {
  ClaudeProcess,
  ProcessExit,
  SpawnArgs,
  SpawnFn,
} from './subprocess.ts'

import type { make_claude_code_harness as _factory } from './harness.ts'

/**
 * Type-level assertion: the factory returns something assignable to
 * foundry-core's `Harness` type. Any drift (a missing method, a wrong
 * name type, a capability set whose element type widens past `Capability`)
 * breaks compilation here before a consumer ever sees it.
 *
 * @example
 * // type-only; no runtime cost
 * const _: Harness = make_claude_code_harness()
 */
export type __HarnessContractAssertion = ReturnType<typeof _factory> extends Harness ? true : never
