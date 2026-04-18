# Phase 1: Runnable Core — Types, Primitives, Engine, Mock Harness, First Example

## Goal

Stand up the load-bearing substrate of Foundry so a contributor can clone, install,
and actually run a workflow end-to-end against a deterministic in-process harness.
When this phase lands, the four alpha packages exist inside the workspace, the
framework's type contract is locked, all eleven composition primitives are
exercisable, the engine interprets any Step with scoped child contexts and
streaming events, the describe/hydrate round-trip is byte-stable, the mock
harness is a first-class citizen, and the `single-agent` example runs end-to-end
against the mock to print a successful multi-step run.

This is the phase where Foundry's semantic promises become testable. Every
primitive ships with a factory test, a round-trip test, and a failure-mode test
that pins its typed `StepError` variant. The engine meets its <5ms-per-boundary
overhead budget, propagates aborts within five seconds without leaking zombie
promises, and proves that child composites get an isolated budget, a prefixed
logger, and a linked abort signal. The mock harness supports canned responses
by exact match, regex, and callback; declares a capability set; and makes zero
network calls under any circumstance.

The demo at the end of this phase is `pnpm --filter example-single-agent start`
printing a successful script→agent→script run against canned mock responses,
with structured event output on stdout. Claude Code harness work, the rest of
the composite library, the remaining examples, and the cross-cutting
publication gates (CI workflow, coverage thresholds, doc-sync, link-check,
executable-examples, packaged-export check) land in later phases.

## Context

The Foundry repo is an established pnpm workspace with a working `pnpm check`
pipeline (typecheck, oxlint, ast-grep, markdownlint, knip, fallow, agnix,
vitest), a shared tsconfig base, ast-grep rules under `tools/ast-grep/rules/`,
and scaffolding skills under `.claude/skills/`. That infrastructure is stable;
this phase builds into it rather than replacing any part of it.

No Foundry alpha package source exists yet. This phase creates the four
packages required by the spec inside the existing workspace layout and wires
them into the existing check pipeline. The repo's `CLAUDE.md` already
documents the snake_case / no-classes / Result-discipline style; the ast-grep
rules already forbid classes. This phase must keep those invariants green.

The `harness-claude-code` package is created as a minimal shell in this phase
(valid `package.json`, `tsconfig.json`, `src/index.ts`, README skeleton) so
workspace wiring is uniform, but no subprocess logic lands yet — that is
Phase 2. The `workflows-standard` package ships as a shell that re-exports
`with_feedback` from core; its substantive composites land in Phase 3.

## Acceptance Criteria

1. Four package directories exist under `packages/`: `foundry-core`,
   `harness-mock`, `harness-claude-code`, `workflows-standard`. Each carries
   a `package.json` with `"type": "module"`, valid ESM-only `exports`
   declarations, a `tsconfig.json` extending the workspace base, a
   `vitest.config.ts`, a `src/index.ts` as the public entry, and a
   `README.md` matching the design brief's README skeleton (package name,
   one-sentence purpose, Install, Quick start, Examples, API, Status).
2. `pnpm install && pnpm -r typecheck && pnpm -r test --run && pnpm -r build`
   exits 0 from a fresh clone. The existing `pnpm check` pipeline also
   passes with the new packages in scope.
3. `foundry-core` exports from `src/index.ts` the full load-bearing type
   surface: `Result<T>` with constructors `ok` and `err` and combinators
   `map_result` and `flat_map_result`; `Step<I, O>`, `StepDescriptor`,
   `Agent<I, O>`, `Tool`, `Context`, `Provider`, `Harness`; the `StepError`
   tagged union with variants `BudgetExceeded`, `HarnessUnavailable`,
   `SchemaViolation`, `Timeout`, `ProviderError`, `CompositeChildFailed`,
   and `UserAborted`; `Schema<T>` with `infer_schema`, `validate_input`,
   and `validate_output`; branded `HarnessName`, `ProviderName`, and
   `StepId`.
4. Every public symbol exported from `foundry-core/src/index.ts` and
   `harness-mock/src/index.ts` carries a JSDoc block with purpose,
   parameters, return, and at least one `@example` fenced code block.
5. A contract test at `packages/foundry-core/src/__tests__/contract.test.ts`
   fails if `ProviderEvent` grows beyond 8 variants or `InvokeRequest`
   grows beyond 6 fields.
6. A dependency-direction test fails if `foundry-core` imports anything
   from any `@foundry/harness-*` package. The test must live in
   `foundry-core` and pass with zero such imports today.
7. Every `StepError` variant carries, at minimum, a step id, phase, and
   (where applicable) an original cause. A unit test asserts each
   variant's required fields.
8. `Result` constructor helpers (`ok`, `err`) and combinators
   (`map_result`, `flat_map_result`) have unit tests covering success,
   failure, and chained ok/err transitions.
9. Schema validation tests confirm that inputs failing a schema produce a
   `SchemaViolation` `Result`, not a thrown exception, and that the error
   carries the schema name.
10. Branded-type tests confirm that assigning a raw `string` to a
    `HarnessName`, `ProviderName`, or `StepId` position fails typecheck,
    and that brand constructors validate shape.
11. `foundry-core` exports all eleven primitives from `src/index.ts` as
    factory functions returning plain `Step` values: `step`, `agent`,
    `sequence`, `parallel`, `branch`, `loop`, `map`, `with_feedback`,
    `checkpoint`, `passthrough`, `shadow_eval`. No primitive is a class
    instance, uses `this`, or introduces a prototype chain.
12. Each primitive has a factory test (construct with valid inputs, run
    against the mock harness, assert on output shape), a round-trip test
    (construct → `describe()` → `hydrate()` → `describe()` → deep-equal),
    and at least one failure-mode test asserting the correct `StepError`
    variant.
13. `sequence` short-circuits: a test proves the third child does not run
    when the second fails, and the error names the failing child's
    step id. `parallel` uses `Promise.allSettled` semantics: a test
    proves a failing child does not abort siblings and the keyed result
    record contains all outcomes. `branch` with no matching arm and no
    fallback produces `CompositeChildFailed`; with a fallback, the
    fallback runs. `loop` terminating at `max_iterations` produces a
    typed error and the iteration count is visible on emitted events.
    `map` preserves index alignment on partial failure. `with_feedback`
    passes the feedback string into the worker's next input (asserted by
    a test). `checkpoint` creates a git tag at run time against a
    temporary git repo and errors cleanly with a typed error when a
    dirty tree would break rollback. `shadow_eval` errors at construction
    when wrapped with a workflow that would mutate state outside the
    repo, and an integration test simulates a judge veto and asserts git
    rollback occurred.
14. A single engine function `run(step, input, ctx): Promise<Result<O>>`
    interprets every primitive. A nested-composite test (composite in
    composite in composite) emits the correct ordered sequence of
    `step_start`, `step_end`, `step_error`, and `step_progress` events
    and produces the expected output.
15. `engine/__tests__/overhead.bench.ts` runs a synthetic workflow of 100
    passthrough steps and asserts
    `(total_runtime − Σ leaf_runtimes) / step_count < 5ms`; the bench
    fails CI on regression.
16. An abort test starts a long-running mock agent, calls
    `ctx.abort.abort()`, observes `ctx.abort.aborted === true`, sees the
    step resolve to `{ ok: false, error: UserAborted }` within 5 seconds,
    and records zero zombie promises via a vitest global
    unhandled-rejection listener.
17. A scoped-child-context test proves that a child composite writing to
    `ctx.extensions` does not mutate the parent's `extensions`, that the
    child budget is independent of the parent's, and that the child's
    logger id is prefixed with the child's step id.
18. A contract test iterates over every primitive and asserts the
    round-trip invariant; a nested-workflow round-trip test constructs a
    sequence of parallels containing agents, serializes to YAML,
    hydrates, runs against the mock harness, and asserts output matches.
19. YAML serialization produces stable field order `id`, `kind`,
    `input_schema`, `output_schema`, `config`, `children`; a snapshot
    test fails if the order changes. JSON serialization parses to an
    identical in-memory value. A YAML file with an unknown `kind`
    produces a `SchemaViolation` whose message names the unknown kind.
20. `harness-mock` implements the `Harness` type exactly (verified by a
    type-level assertion), supports canned responses keyed by exact
    match, regex, and predicate callback, supports configurable
    artificial latency, declares an explicit capability set, and
    errors with `HarnessUnavailable` when a workflow requests a
    capability outside that set (the error message names the missing
    capability).
21. The mock harness emits `ProviderEvent`s through `ctx.emit` in
    streaming order without buffering; a subscribe-early test observes
    events as they arrive. The mock's emitted event shape is codified
    as a fixture that Phase 2's Claude Code harness will reuse, so both
    harnesses emit the same variants in the same order for a matched
    fixture.
22. A network-silence test mocks `fetch`, `node:http`, and `node:https`
    to throw on invocation; the full `harness-mock` test suite passes
    with zero calls to any of them.
23. `examples/single-agent/` exists with its own `package.json`
    depending on workspace packages, a `README.md` following the
    README skeleton, and a runnable `pnpm --filter example-single-agent
    start` command. The example's code is additionally exercised by a
    test under `examples/__tests__/` that runs against the mock harness
    and passes.
24. The project's existing `ast-grep` rules continue to forbid `class`,
    `extends`, `implements`, and user-defined `new` across every new
    package's source tree; `pnpm check` stays green.
25. Runtime dependency discipline holds: `foundry-core` depends on
    `zod` and `yaml` at runtime and nothing else; `harness-mock` depends
    on `foundry-core` and nothing else; `workflows-standard` depends on
    `foundry-core` and nothing else; `harness-claude-code`'s shell
    depends on `foundry-core` and nothing else.

## Spec Reference

- §1 — the four alpha packages and the fresh-clone build contract (the
  packaged-export check and full CI wiring land in Phase 3).
- §2 — the load-bearing types in full, with JSDoc and `@example` on every
  public symbol, the `ProviderEvent`/`InvokeRequest` variant caps, and
  the core→harness dependency direction.
- §3 — every primitive in its entirety, including `shadow_eval`'s
  construction-time check that the wrapped workflow is pure-filesystem.
- §4 — the engine as a single `run` function, event emission at step
  boundaries, scoped child contexts, abort propagation within 5s, and
  the <5ms overhead target.
- §5 — `describe`/`hydrate` on every primitive, the round-trip invariant
  contract test, stable YAML field order, and typed errors for unknown
  `kind`.
- §6 — the mock harness as a first-class citizen: `Harness` conformance,
  canned responses, latency, capabilities, event-shape parity with the
  future real harness, and network silence.
- §9 — the `single-agent` example only (the other two land in Phase 3).
- §11 items 3–5 (primitive tests, engine overhead, round-trip invariant)
  and item 12 (variant caps and the no-class / no-extends lint) are
  satisfied to the extent this phase's surface covers them.
