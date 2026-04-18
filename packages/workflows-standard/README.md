# workflows-standard

Composites that turn Foundry primitives into the patterns real workflow authors reach for. Harness-agnostic; depends only on `foundry-core`.

## Install

```sh
pnpm add workflows-standard
```

## Quick start

A three-specialist jury: each specialist drafts a take, the synthesizer merges them into one recommendation. The fan-out runs in parallel against whichever `Harness` the caller wired into the `Context`.

```ts
import {
  make_context,
  run,
  step,
  type Step,
} from 'foundry-core'
import { ensemble } from 'workflows-standard'

const clarity = step<string, string>('clarity', async (draft) => `clarity: ${draft}`)
const tone = step<string, string>('tone', async (draft) => `tone: ${draft}`)
const evidence = step<string, string>('evidence', async (draft) => `evidence: ${draft}`)

const merge = step<string, string>('merge', async (joined) => `REVIEW:\n${joined}`)

const specialists: readonly Step<string, string>[] = [clarity, tone, evidence]
const review_panel = ensemble<string, string, string>('review_panel', {
  specialists,
  mode: 'free_form',
  synthesizer: merge,
})

const result = await run(review_panel, 'a draft document', make_context())
if (result.ok) {
  // result.value is `REVIEW:\n### clarity\n...\n\n### tone\n...\n\n### evidence\n...`
  void result.value
}
```

## ensemble

`ensemble(id, { specialists, synthesizer, mode })` fans `N` specialists out in parallel, collects their proposals, then hands them to a synthesizer. Two synthesis modes: `free_form` joins successful outputs into a labelled string; `structured` hands the synthesizer a validated `{ proposals, failures }` record keyed by specialist id. Specialist failures never cancel siblings — the synthesizer chooses whether partial output is acceptable.

```ts
import {
  err,
  make_context,
  ok,
  run,
  schema_violation,
  step,
  type Step,
} from 'foundry-core'
import {
  ensemble,
  type EnsembleProposals,
} from 'workflows-standard'

// Three specialists, each producing a short note about the draft.
const a = step<string, string>('a', async (draft) => `a-note: ${draft}`)
const b = step<string, string>('b', async (draft) => `b-note: ${draft}`)
const c = step<string, string>('c', async (draft) => `c-note: ${draft}`)
const specialists: readonly Step<string, string>[] = [a, b, c]

// Structured synthesizer: sees a validated record, chooses its own policy
// on partial output.
const synthesizer = step<EnsembleProposals<string>, string>(
  'merge',
  async (bundle) => {
    const kept = Object.entries(bundle.proposals)
      .map(([id, body]) => `- ${id}: ${body}`)
      .join('\n')
    const failed = Object.keys(bundle.failures).toSorted().join(',')
    return `PANEL (${failed ? `failures: ${failed}` : 'all passed'}):\n${kept}`
  }
)

const panel = ensemble<string, string, string>('panel', {
  specialists,
  mode: 'structured',
  synthesizer,
  // Reject non-string proposals; rejected values move from `proposals` to
  // `failures` so the synthesizer can still run on the rest.
  validate_proposal: (v) =>
    typeof v === 'string'
      ? ok(v)
      : err(
          schema_violation({
            step_id: 'panel',
            phase: 'run',
            schema_name: 'proposal',
            issues: [{ path: [], message: 'expected string' }],
          })
        ),
})

const result = await run(panel, 'draft', make_context())
void result
```

## adversarial

`adversarial(id, { worker, evaluator, max_retries })` runs a worker, then an evaluator. A `{ verdict: 'pass' }` verdict returns the worker's output. A `{ verdict: 'fail', feedback }` verdict threads the feedback into the worker's next input and re-runs. After `max_retries` consecutive failures the composite returns a typed `composite_child_failed` wrapping a `schema_violation` naming the evaluator.

```ts
import {
  make_context,
  run,
  step,
} from 'foundry-core'
import {
  adversarial,
  type AdversarialEvaluatorInput,
  type AdversarialVerdict,
  type AdversarialWorkerInput,
} from 'workflows-standard'

const worker = step<AdversarialWorkerInput<string>, string>(
  'worker',
  async ({ input, feedback }) =>
    feedback ? `${input} (revised after: ${feedback})` : `${input} (draft)`
)

const evaluator = step<
  AdversarialEvaluatorInput<string, string>,
  AdversarialVerdict
>('evaluator', async ({ output }) =>
  output.includes('revised')
    ? { verdict: 'pass' }
    : { verdict: 'fail', feedback: 'tighten the intro' }
)

const reviewed = adversarial<string, string>('reviewed_draft', {
  worker,
  evaluator,
  max_retries: 3,
})

const result = await run(reviewed, 'plan', make_context())
if (result.ok) {
  // `plan (revised after: tighten the intro)`
  void result.value
}
```

## research_cycle

`research_cycle(id, { gap_analyzer, specialists, synthesizer, max_iterations })` loops gap analysis → parallel specialist investigations → synthesizer. Findings accumulate across iterations; a specialist on iteration 2 sees everything iterations 0 and 1 produced. The cycle terminates on `no_gaps` (the analyzer returns an empty `gaps` array) or on `max_iterations` (typed error). The synthesizer runs once, on the accumulated findings, and sees the termination reason.

```ts
import {
  make_context,
  run,
  step,
} from 'foundry-core'
import {
  research_cycle,
  type GapAnalysis,
  type GapAnalyzerInput,
  type SpecialistInput,
  type SynthesizerInput,
} from 'workflows-standard'

// Analyzer names one new gap per iteration, then reports no gaps.
const gap_analyzer = step<GapAnalyzerInput<string>, GapAnalysis>(
  'gap_analyzer',
  async ({ findings }) =>
    findings.length < 2 ? { gaps: [`gap-${findings.length}`] } : { gaps: [] }
)

const market = step<SpecialistInput<string>, string>(
  'market',
  async ({ gap }) => `market view on ${gap}`
)
const tech = step<SpecialistInput<string>, string>(
  'tech',
  async ({ gap }) => `tech view on ${gap}`
)

const synthesizer = step<SynthesizerInput<string>, string>(
  'synthesize',
  async ({ findings, reason }) =>
    `[${reason}] ${findings.map((f) => f.body).join(' | ')}`
)

const investigate = research_cycle<string, string>('investigate', {
  gap_analyzer,
  specialists: [market, tech],
  synthesizer,
  max_iterations: 5,
})

const result = await run(investigate, 'should we launch?', make_context())
void result
```

## refine_loop

`refine_loop(id, { initial, refiner, converged, max_iterations })` runs `initial` once to produce the first draft, then iterates `refiner(draft)` until `converged(draft)` returns true or `max_iterations` is reached. Each iteration sees the prior output as its input. Hitting the iteration cap without converging produces a typed `composite_child_failed`.

```ts
import {
  make_context,
  run,
  step,
} from 'foundry-core'
import { refine_loop } from 'workflows-standard'

const draft = step<string, string>('draft', async (topic) => `Draft about ${topic}.`)
const polish = step<string, string>('polish', async (prev) => `${prev} (polished)`)

const polish_to_length = refine_loop<string, string>('polish_to_length', {
  initial: draft,
  refiner: polish,
  converged: (current) => current.length >= 40,
  max_iterations: 10,
})

const result = await run(polish_to_length, 'foundry', make_context())
void result
```

## with_feedback

`with_feedback(id, { worker, evaluator, max_retries })` is re-exported from `foundry-core` for symmetry with the other composites. A worker produces an output; an evaluator returns `{ verdict: 'pass' }` or `{ verdict: 'fail', feedback }`; a failing verdict re-runs the worker with the feedback string threaded into its next input. The evaluator input shape is `{ input, output }`; the worker input shape is `{ input, feedback }` where `feedback` is `null` on the first pass.

```ts
import {
  make_context,
  run,
  step,
} from 'foundry-core'
import {
  with_feedback,
  type FeedbackInput,
  type Verdict,
} from 'workflows-standard'

const worker = step<FeedbackInput<string>, string>(
  'draft',
  async ({ input, feedback }) =>
    feedback ? `${input} revised: ${feedback}` : `${input} v1`
)

const evaluator = step<
  { readonly input: string; readonly output: string },
  Verdict
>('judge', async ({ output }) =>
  output.includes('revised')
    ? { verdict: 'pass' }
    : { verdict: 'fail', feedback: 'tighten it' }
)

const guarded = with_feedback<string, string>('guarded_draft', {
  worker,
  evaluator,
  max_retries: 2,
})

const result = await run(guarded, 'launch plan', make_context())
void result
```

## API

All exports live in `src/index.ts`:

- `ensemble(id, options)` — fan-out-then-synthesize with structured or free-form modes.
- `adversarial(id, options)` — worker paired with evaluator, retry-on-fail.
- `research_cycle(id, options)` — iterative gap-driven research with accumulating findings.
- `refine_loop(id, options)` — iterate a draft until a convergence predicate fires.
- `with_feedback(id, options)` — re-exported from `foundry-core` for symmetry.
- Types: `EnsembleMode`, `EnsembleOptions`, `EnsembleProposals`, `EnsembleStructuredOptions`, `EnsembleFreeFormOptions`, `AdversarialOptions`, `AdversarialWorkerInput`, `AdversarialEvaluatorInput`, `AdversarialVerdict`, `ResearchCycleOptions`, `Finding`, `GapAnalysis`, `GapAnalyzerInput`, `SpecialistInput`, `SynthesizerInput`, `RefineLoopOptions`, `Verdict`, `FeedbackInput`, `WithFeedbackOptions`.

## Status

Alpha. Each composite ships with unit tests against the mock harness, a round-trip test through `describe`/`hydrate`, and a dependency-direction test confirming the package imports nothing from any harness package.

## License

MIT. See [`LICENSE`](../../LICENSE) at the repo root.
