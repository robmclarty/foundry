// Shell for the claude-code harness. Phase 1 ships only the branded name
// so workspace wiring is uniform; the subprocess lifecycle lands in
// Phase 2.

import { harness_name, type HarnessName } from 'foundry-core'

/**
 * Name under which the forthcoming claude-code harness registers itself.
 * Use it when declaring an `agent` that will run against the real Claude
 * Code CLI once Phase 2 lands.
 *
 * @example
 * import { CLAUDE_CODE_HARNESS_NAME } from 'harness-claude-code'
 * const a = agent({ id: 'plan', harness: CLAUDE_CODE_HARNESS_NAME, model: 'claude-haiku-4-5-20251001', system: '...' })
 */
export const CLAUDE_CODE_HARNESS_NAME: HarnessName = harness_name('claude-code')
