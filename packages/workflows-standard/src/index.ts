// Public entry for workflows-standard. Every composite here is
// harness-agnostic — it composes foundry-core primitives and has no
// dependency on any harness package. `with_feedback` is re-exported from
// foundry-core for completeness.

export { ensemble } from './ensemble.ts'
export type {
  EnsembleMode,
  EnsembleOptions,
  EnsembleProposals,
  EnsembleStructuredOptions,
  EnsembleFreeFormOptions,
} from './ensemble.ts'

export { adversarial } from './adversarial.ts'
export type {
  AdversarialEvaluatorInput,
  AdversarialOptions,
  AdversarialVerdict,
  AdversarialWorkerInput,
} from './adversarial.ts'

export { research_cycle } from './research_cycle.ts'
export type {
  Finding,
  GapAnalysis,
  GapAnalyzerInput,
  ResearchCycleOptions,
  SpecialistInput,
  SynthesizerInput,
} from './research_cycle.ts'

export { refine_loop } from './refine_loop.ts'
export type { RefineLoopOptions } from './refine_loop.ts'

// Re-exported from foundry-core for completeness.
export { with_feedback } from 'foundry-core'
export type { Verdict, FeedbackInput, WithFeedbackOptions } from 'foundry-core'
