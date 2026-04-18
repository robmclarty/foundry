# Foundry — Alpha

## Intent

Build the articulation layer for composable agentic workflows: a TypeScript
framework of primitives and composites whose organizing principle is
**compositional recursion** — a workflow is a step, and any step position can
hold a workflow. The alpha establishes the load-bearing core: primitives,
engine, serialization, a mock harness, and one real harness that wraps the
`claude --print` subprocess (OAuth-authenticated Claude Code). It is the
substrate on which later workflows (ridgeline, quick_fix, codebase_health,
migration) will be assembled, and on which the mindustry authoring UI will
eventually sit.

The why: existing agent frameworks (mastra, langchain, crewai) treat agents as
the unit of composition and workflows as configuration around one agent. That
is wrong for long-horizon work, which is mostly deterministic scaffolding
(checkpoints, phase parsing, budget tracking, feedback generation) wrapping
probabilistic steps. Foundry composes agent calls and deterministic scripts as
equal citizens, exposes recurring agentic patterns (ensemble, adversarial,
research_cycle, refine_loop, with_feedback) as named composites, and does all
of it with small, stable, provider-neutral contracts that can absorb the model
ecosystem's churn.

This build is the spine. Everything downstream — ridgeline v2, the mindustry
UI, the workflow library, the verify/memory MCPs, the evaluation suite — ties
into this spine. If the contracts in alpha are right, every later build is
additive.

## Scope

Size: **large** (framework-level, multi-package).

**In scope**

- Monorepo scaffolded with pnpm workspaces, TypeScript 5.9+ strict, vitest,
  oxlint, changesets, markdownlint, GitHub Actions CI.
- `foundry-core` package: load-bearing types (Result, Step, Context,
  Provider, Harness, Tool, Agent, Schema, StepError) and the single engine
  entrypoint `run(step, input, ctx)`.
- Composition primitives: `step`, `agent`, `sequence`, `parallel`, `branch`,
  `loop`, `map`, `with_feedback`, `checkpoint`, `passthrough`.
- The `shadow_eval` primitive (new, from harness-engineering-for-foundry2 §5):
  an evaluator running alongside the main phase against shared filesystem
  state, joining before commit, rolling back via git checkpoint on veto.
- Serialization contract: every primitive implements `describe()` returning a
  `StepDescriptor`; `hydrate(descriptor, registry)` is the inverse. The
  round-trip invariant
  (`hydrate(w.describe(), reg).describe()` deep-equals `w.describe()`)
  is enforced by tests for every primitive and composite.
- Harness MVP: `@foundry/harness-mock` (canned responses, first-class for
  tests) and `@foundry/harness-claude-code` (subprocess wrapping
  `claude --print`, OAuth-authenticated via the Claude Code CLI, streaming
  JSON output parsed into foundry events, tool-call loop, skills and
  subagents and MCP capability surface).
- Composites in `@foundry/workflows-standard`: `ensemble`, `adversarial`,
  `research_cycle`, `refine_loop`, `with_feedback` (re-exported from core).
- Unit tests (vitest) for every primitive and composite against the mock
  harness; coverage ≥80% for core, ≥70% for each harness.
- Three executable example workflows in `examples/` demonstrating: a single
  agent call, an ensemble + synthesizer, and an adversarial worker+evaluator.
- READMEs at every package root, with executable code blocks in the test
  suite.

**Out of scope (deferred to later builds)**

- `@foundry/harness-claude-api` (direct HTTP to the Anthropic Messages
  API for cheap evaluators and classifiers). Useful later; alpha is
  OAuth-only via `claude --print`.
- `@foundry/harness-ollama` (local HTTP, model capability registry).
- Hardened sandboxing (bwrap, greywall). Alpha uses `claude --print`'s
  own process model and the repo working tree as the boundary; the
  heavier sandbox primitives port over in a later build.
- The full `ridgeline` workflow port. Alpha ships the framework; the
  workflow gets its own build once the composites are stable.
- `mindustry` (authoring and monitoring UI). Depends on serialization
  being settled, which this build establishes but does not exercise at UI
  scale.
- `foundry-verify` and `foundry-memory` MCP servers (three-tier memory,
  lessons, decisions, episodic traces, semantic index). Documented as future
  contracts; not implemented here.
- `foundry-evals` suite with CODEJUDGE-style judge and JRH invariance check.
  Scoped separately once the framework has real workflows to measure.
- Meta workflows (`lesson_promotion`, `eval_rerun`, `harness_audit`).
- Nested workflow *references* (loading a workflow by id from a registry).
  Nested workflow *composition* (a composite containing another composite in
  the same process) ships in alpha.
- Cross-harness mid-execution delegation.
- Persistent run state beyond git checkpoints.
- Non-TS step scripting (Python blocks).

## Solution Shape

Four-layer architecture, one direction of dependency:

```
workflow library  (ensemble, adversarial, research_cycle, refine_loop)
         ↓ depends on
  foundry core   (primitives, engine, context, serialization, types)
         ↑ depends on                       ↑ depends on
  harnesses    (mock, claude-code)     examples, future workflows
```

A user writes a workflow as a TypeScript value: plain data with function-valued
fields, no classes. The user invokes `engine.run(workflow, input, ctx)`. The
engine walks the composition graph. Leaf steps (`script`, `agent`) run their
own `run` method; composites (`sequence`, `parallel`, `branch`, `loop`, `map`,
`with_feedback`, `shadow_eval`) are interpreted by the engine. Agent leaves
dispatch to a harness resolved from `ctx.harnesses`; harnesses talk to a
provider; events stream back through `ctx.emit`.

Workflows round-trip losslessly between TypeScript construction form and a
data form (JSON or YAML) via `describe()` and `hydrate()`. This is the invariant
that unlocks mindustry, nested workflow references, and registry-based
distribution in later builds.

Failures are values, never exceptions. Every step returns
`Result<T> = { ok: true; value } | { ok: false; error; partial? }`. Errors are
a tagged union (`BudgetExceeded | HarnessUnavailable | SchemaViolation |
Timeout | ProviderError | CompositeChildFailed | UserAborted`). Abort signals
propagate through context.

The framework is local-first, single-node, single-user. Git is assumed.
Checkpoints are git commits.

## Risks & Complexities

- **Contract stability.** Provider and Step are load-bearing. Any change after
  alpha ripples. Lock them at ≤8 event types and ≤6 invoke-request fields; add
  only with version bumps and justification.
- **Serialization round-trip.** The round-trip invariant is acid-test-level:
  if it fails for any primitive, the recursive promise (workflows are steps,
  any step can hold a workflow) collapses. Every primitive must prove it.
- **Context scoping for nested workflows.** When a workflow-inside-a-workflow
  runs, it needs its own budget, its own logger context, its own abort signal
  that respects the parent's. `run(child, input, ctx)` must create a scoped
  child context, not pass the parent through directly. A flat global context
  silently breaks recursion.
- **shadow_eval rollback discipline.** The primitive's contract must
  explicitly forbid workflows that mutate state outside the repo, because git
  is the only rollback mechanism. External-state shadow eval is a saga
  problem and is not in scope.
- **Engine overhead budget.** Target: <5ms per step boundary
  (total_runtime − sum(leaf_runtimes) / step_count). Regressing this means the
  engine has grown complexity it cannot afford.
- **Subprocess lifecycle edge cases.** `claude --print` can hang, stall on
  first output, emit partial JSON across chunk boundaries, or exit with
  stderr that looks nothing like a structured error. The harness owns
  startup timeout, stall timeout, SIGTERM/SIGKILL escalation, stream
  parsing, and malformed-output recovery — all inside the harness, never
  bubbled to workflow authors as raw subprocess failures. These rules are
  the extraction target from ridgeline v1's `claude.exec.ts` and
  `stream.parse.ts`.
- **OAuth state lives outside the repo.** Alpha assumes a logged-in
  `claude` CLI on the host (`~/.claude/` or wherever the CLI keeps
  tokens). Foundry does not manage the login flow, does not store
  tokens, and does not read them. A missing login surfaces as
  `HarnessUnavailable` with a clear "run `claude /login`" message, not
  as a cryptic subprocess error.
- **Mock harness fidelity.** The mock needs to canned-respond to the same
  event shapes the real harnesses emit, or workflow authors will unit-test
  against a lie. Mock is shipped alongside the real harnesses, not as an
  afterthought.
- **"Is this a primitive or a composite?" pressure.** Every proposed primitive
  must answer: can this be expressed in user-space with existing primitives?
  If yes, it is a composite, not a primitive. The test is the gate.
- **Budget and cost tracking across nested subprocesses.** An ensemble that
  fans out across several `claude --print` specialists needs aggregated
  budgets. In alpha, per-subprocess sub-budgets parsed from token-usage
  events with a soft global cap; full accounting deferred.
- **No backward compatibility with ridgeline v1.** A migration guide ships
  with the later ridgeline port build, not with alpha. Alpha is framework
  only; no v1 compatibility shims anywhere.

## Existing Landscape

**Codebase state.** Greenfield repo at
`/Users/robmclarty/Projects/foundry/code/@robmclarty:foundry`. Currently
contains only this `.ridgeline/builds/alpha/` directory. No prior code to
integrate with. No conventions to respect except those declared here and
in `constraints.md`.

**External dependencies.**

- `zod` for schemas. Used in core.
- `yaml` for serialization. Used in core.
- The `claude` CLI (Claude Code), OAuth-authenticated on the host (via
  `claude login` / `claude /login`). The `@foundry/harness-claude-code`
  package spawns `claude --print` via `node:child_process`; no SDK
  dependency.
- `vitest` for tests.
- `oxlint` for linting.
- `changesets` for versioning.
- No `lodash`, `radash`, `es-toolkit`, or other utility grab-bags.
- No `@anthropic-ai/sdk` in alpha. Direct HTTP access lands in a later
  build when a lightweight evaluator harness is needed.

**Data structures.** The core domain types (sketched here; full definitions in
spec.md):

- `Result<T>` — tagged union, success or typed error with optional partial.
- `Step<I, O>` — `{ id, kind, input_schema, output_schema, describe, run }`.
- `Agent<I, O>` — a Step with `kind: 'agent'` plus harness name, model,
  system prompt, tools, capability request, budget limit.
- `Tool` — `{ name, description, input_schema, run }`. Plain data.
- `Context` — `{ logger, budget, harnesses, providers, cwd, git, abort, emit,
  extensions }`. Passed explicitly; no implicit globals.
- `Provider` — `{ name, capabilities, invoke(req) → AsyncIterable<event> }`.
- `Harness` — `{ name, capabilities, execute(config) → Promise<Result> }`.
- `StepDescriptor` — `{ id, kind, input_schema, output_schema, config,
  children? }`. The data form.

**Relevant modules from upstream projects.**

- `ridgeline v1` (`~/Projects/ridgeline/code/ridgeline`): source for the
  claude-code subprocess lifecycle (future build), ensemble and
  research_cycle composite patterns (ported in this build), and the planning
  agents' prompt structure. v1 is the reference, not a dependency.
- Honk (Spotify, Dec 2025) — reference architecture for the verify MCP
  contract (documented; not built in alpha).
- Böckeler (Martin Fowler, April 2026) — the guides/sensors ×
  computational/inferential 2×2 is the mental model behind how composites
  relate to verifiers and judges.

## Technical Preferences

**Error handling: fail-as-value, never-throw.** Every step catches its own
exceptions and converts them to `{ ok: false, error: StepError }`. The engine
never crashes a workflow on an uncaught throw. Composites decide whether to
short-circuit, collect partials, or retry. Abort signals are respected within
5 seconds of user Ctrl-C.

**Performance.** Engine overhead under 5ms per step boundary. Streaming
preserved end-to-end (provider events reach `ctx.emit` without buffering). No
synchronous filesystem I/O on hot paths. Parallel composites use
`Promise.allSettled`, never `Promise.all`.

**Security.** No secrets outside environment variables. No telemetry. No
network calls from core (core has zero dependencies on harnesses). Harnesses
declare their own network surface.

**Trade-offs.**

- *Minimalism over convenience.* Small surface area, predictable behavior.
  If a convenience helper can be inlined in three lines of user code, it does
  not ship in core.
- *Plain data over objects-with-methods.* Every entity is a value; every
  operation is a function. No classes, no `this`, no `extends`, no inheritance
  for user-defined types.
- *Types carry meaning.* Branded or nominal typing (`HarnessName`, `StepId`,
  `ProviderName`) over naked `string`.
- *One execution path.* Single engine function; no pluggable runners, no
  strategy-pattern gymnastics.
- *Functional composition over chainable builders.* Operators return plain
  `Step` values. No fluent DSL.

**Style.**

- snake_case for variables and functions (`run_step`, `build_phase`).
- PascalCase for types and type parameters (`Step`, `HarnessName`).
- SCREAMING_SNAKE_CASE for constants (`DEFAULT_STALL_TIMEOUT_MS`).
- kebab-case for package and file names (`harness-claude-code`,
  `ensemble-synth.ts`).
- Verbs for functions, nouns for data (`run_step`, not `step_runner`).
- Prose comments that explain *why*. Remove any comment that explains *what*.
- Imperative commit messages ("add ensemble composite"), body explains why.
