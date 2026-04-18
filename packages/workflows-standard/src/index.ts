// Shell for workflows-standard. Phase 1 re-exports `with_feedback` from
// foundry-core so the package's surface is non-empty; the full composite
// library lands in Phase 3.

export { with_feedback } from 'foundry-core'
export type { Verdict, FeedbackInput, WithFeedbackOptions } from 'foundry-core'
