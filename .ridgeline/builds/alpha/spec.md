# Foundry — Alpha Spec

*What the alpha build delivers, expressed as outcomes and verifiable
acceptance criteria. The four-layer architecture (harnesses → core →
workflow library → examples) is the invariant shape; this document lists the
features inside it.*

## §1 The monorepo and build toolchain

Deliver a pnpm-workspaces monorepo that any contributor can clone, install,
and build in one command. The toolchain supports TypeScript 5.9+ strict
mode, ESM-only, Node 22+, with zero polyfills. CI runs on GitHub Actions
and blocks merges on typecheck, lint, unit tests, build, and a
packaged-export check.

**Packages scaffolded at the repo root:**

- `packages/foundry-core`
- `packages/harness-mock`
- `packages/harness-claude-code`
- `packages/workflows-standard`
- `examples/` (not a package; scripts only)

Each package has a root `README.md`, a `package.json` with correct `exports`
declarations, its own `tsconfig.json` extending a shared base, and a `vitest`
suite that runs from the package root.

**Acceptance**

- `pnpm install && pnpm build && pnpm test` exits 0 from a fresh clone.
- `pnpm pack` produces a tarball for every package; unpacking the tarball
  into a fresh `node_modules/` and importing the package's public entry
  succeeds (the "packaged-export check").
- GitHub Actions CI on `main` runs typecheck, lint, tests, build, and the
  packaged-export check; a failure in any blocks merge.
- `pnpm tsc --noEmit` in every package succeeds with `strict: true`,
  `noUncheckedIndexedAccess: true`, and `exactOptionalPropertyTypes: true`.
- Root files exist: `LICENSE` (MIT), `README.md`, `CLAUDE.md`,
  `AGENTS.md`, `CHANGELOG.md`, `.changeset/config.json`.

## §2 The load-bearing types

`foundry-core` exports a small, documented set of types that every other
package depends on. These types are the framework contract; changing them
after alpha requires a minor or major version bump and a changeset entry.

**Types that must exist and be exported from `foundry-core`:**

- `Result<T>` — tagged union: `{ ok: true; value: T } | { ok: false; error:
  StepError; partial?: unknown }`. Constructor helpers `ok(value)` and
  `err(error, partial?)`. Utility combinators `map_result`,
  `flat_map_result`.
- `Step<I, O>` — `{ id: string; kind: 'agent' | 'script' | 'composite';
  input_schema: Schema<I>; output_schema: Schema<O>; describe(): StepDescriptor;
  run(input: I, ctx: Context): Promise<Result<O>> }`.
- `StepDescriptor` — `{ id; kind; input_schema; output_schema; config;
  children? }`. JSON-serializable.
- `Agent<I, O>` — extends `Step<I, O>` with `kind: 'agent'`, `harness:
  HarnessName`, `model: string`, `system: string | ((i, ctx) => string)`,
  optional `tools: Tool[]`, optional `capabilities: CapabilityRequest`,
  optional `budget: BudgetLimit`.
- `Tool` — `{ name: string; description: string; input_schema: JsonSchema;
  run(input: unknown, ctx: Context): Promise<Result<unknown>> }`.
- `Context` — `{ logger: Logger; budget: Budget; harnesses:
  Map<HarnessName, Harness>; providers: Map<ProviderName, Provider>; cwd:
  string; git: GitInterface; abort: AbortSignal; emit(event: Event): void;
  extensions: Record<string, unknown> }`.
- `Provider` — `{ name: ProviderName; capabilities: Set<Capability>;
  invoke(req: InvokeRequest): AsyncIterable<ProviderEvent> }`.
- `Harness` — `{ name: HarnessName; capabilities: Set<Capability>;
  execute(config: AgentExecutionConfig): Promise<Result<AgentOutput>> }`.
- `StepError` — tagged union: `BudgetExceeded | HarnessUnavailable |
  SchemaViolation | Timeout | ProviderError | CompositeChildFailed |
  UserAborted`. Each variant carries at minimum: step id, phase, and
  original cause (if any).
- `Schema<T>` — thin wrapper over Zod; helpers `infer_schema`,
  `validate_input`, `validate_output`.
- Branded types: `HarnessName`, `ProviderName`, `StepId`. Not `string`.

**Acceptance**

- Every public type has a JSDoc block with purpose, parameters, return, and
  at least one `@example` fenced code block.
- `ProviderEvent` has at most 8 variants. `InvokeRequest` has at most 6
  fields. Counted by the test `core/__tests__/contract.test.ts`, which
  fails if the count exceeds the limit.
- Result constructors, `map_result`, and `flat_map_result` have unit tests
  covering success, failure, and chaining through ok/err.
- Schema validation tests confirm that inputs failing the schema produce
  `SchemaViolation` errors, not thrown exceptions.
- Importing any foundry-core type from `@foundry/harness-mock` or
  `@foundry/harness-claude-code` succeeds; the reverse (core importing a
  harness) is forbidden by a dependency-check test that fails CI.

## §3 The composition primitives

The primitive set is fixed in alpha. Each primitive is a factory function
returning a plain `Step<I, O>` value. No classes. No inheritance. No
method chaining.

**Primitives that must exist, exported from `foundry-core`:**

- `step(id, fn)` — leaf script step. `fn: (input, ctx) => Promise<O>`;
  exceptions caught and converted to `{ ok: false, error }`.
- `agent(config)` — leaf agent step. Resolves harness from context at run
  time. Rejects at construction if the requested harness is not in the
  registry when `run` is called.
- `sequence(steps)` — runs children in order, threading output as input.
  Short-circuits on first `ok: false`.
- `parallel(steps)` — runs children concurrently via `Promise.allSettled`.
  Returns a keyed record of results. Failure of one child does not cancel
  siblings.
- `branch(arms, fallback?)` — evaluates predicates in order; runs the first
  match; falls back if none match; errors with a typed `StepError` if no
  match and no fallback.
- `loop(cond, body, max_iterations)` — runs body repeatedly until `cond`
  returns false or max reached. Returns the last input. Iteration count
  is visible in emitted events.
- `map(over, body)` — runs body once per element of `over(input)`,
  collecting outputs in order. `Promise.allSettled` semantics; preserves
  index alignment.
- `with_feedback(worker, evaluator, max_retries)` — runs worker; if
  evaluator returns `{ verdict: 'pass' }`, returns worker output; if
  `{ verdict: 'fail', feedback }`, re-runs worker with feedback appended;
  errors after max retries.
- `checkpoint(id)` — creates a git tag at run time; returns input
  unchanged. No-op if the working tree is dirty in a way that breaks
  rollback; the error is typed.
- `passthrough()` — returns input unchanged. Exists for test scaffolding
  and serialization round-trip edges.
- `shadow_eval(main, judge)` — runs `main` on the critical path and `judge`
  in parallel against the same `.foundry/run/<run_id>/` filesystem state.
  Joins on `judge`'s verdict before the downstream step begins; on veto,
  `main`'s git checkpoint is restored. The primitive's contract forbids
  workflows that mutate state outside the repo; attempting to use it with
  such a workflow errors at construction.

**Acceptance**

- Every primitive has a factory test: construct with valid inputs → run
  against mock harness → assert on output shape.
- Every primitive has a round-trip test: construct → `describe()` →
  `hydrate()` → `describe()` → deep-equal assertion.
- Every primitive has at least one failure-mode test asserting the
  emitted `StepError` variant.
- `sequence` short-circuits: test proves the third child does not run
  when the second fails.
- `parallel` does not cancel: test proves a failing child does not abort a
  sibling; both results are returned, one `ok: true`, one `ok: false`.
- `branch` errors with `CompositeChildFailed` when no arm matches and no
  fallback is given.
- `loop` terminates at `max_iterations` with a typed error if the
  condition never flips.
- `with_feedback` re-runs the worker with feedback string visible in the
  worker's input; test asserts the feedback reached the worker.
- `shadow_eval` integration test: simulate a builder writing to the run
  directory; judge vetoes; assert git rollback occurred.

## §4 The engine

A single function `run(step, input, ctx): Promise<Result<O>>` interprets
any step. For leaves (script, agent), `run` dispatches to the step's own
`run` method. For composites, `run` interprets the substructure. The
engine is stateless across runs; all run-specific state lives in
`Context`.

**Engine features:**

- Event emission at step boundaries: `step_start`, `step_end`, `step_error`,
  `step_progress`. Each event carries step id, timestamp, and payload.
- Scoped child contexts: nested steps receive a `Context` whose `budget`
  is a sub-budget, whose `logger` has the child's id prefixed, and whose
  `abort` is a linked signal (fires when parent aborts).
- Abort propagation: Ctrl-C at the CLI or `ctx.abort.abort()` in code
  terminates all in-flight steps within 5 seconds.
- Engine overhead target: <5ms per step boundary (measured as
  `(total_runtime − Σ leaf_runtimes) / step_count`).

**Acceptance**

- `engine/__tests__/overhead.bench.ts` measures step-boundary overhead
  against a synthetic workflow of 100 passthrough steps; asserts <5ms
  average.
- Nested workflow test: a composite containing a composite containing a
  composite runs, emits the correct sequence of `step_start` / `step_end`
  events, and produces the expected output.
- Abort test: a long-running mock agent is aborted; `ctx.abort.aborted`
  becomes true; the step returns `{ ok: false, error: UserAborted }`
  within 5 seconds; no zombie promises leak (verified by an
  unhandled-rejection listener in the test).
- Context scope test: a child composite that writes to `ctx.extensions`
  does not mutate the parent's `extensions`; the child's budget is
  independent of the parent's.
- Event emission test: subscribing to `ctx.emit` captures all boundary
  events in order, with correct ids and timestamps.

## §5 Serialization and round-trip

Workflows have two forms: TypeScript construction (ergonomic) and a data
form (JSON or YAML, canonical). The two are related by `describe()` and
`hydrate(descriptor, registry)`.

**Features:**

- `describe()` on any Step returns a `StepDescriptor` with `id`, `kind`,
  `input_schema` (JSON Schema), `output_schema` (JSON Schema), `config`
  (kind-specific data), and `children?` (array of descriptors for
  composites).
- `hydrate(descriptor, registry)` takes a descriptor plus a
  `HydrationRegistry` (maps kind-specific config to executable
  constructors) and returns a Step.
- Round-trip invariant: for every primitive and every composite,
  `hydrate(w.describe(), reg).describe()` is deep-equal to `w.describe()`.
- YAML as the primary on-disk format with stable field order. JSON is
  supported as an alternate; both parse identically.

**Acceptance**

- A contract test iterates over every primitive and composite in the
  workflow library and runs the round-trip invariant against each. Adding
  a new primitive that breaks the invariant fails CI.
- A nested-workflow round-trip test constructs a sequence of parallels
  containing ensembles containing agents, serializes, hydrates, and runs
  the hydrated workflow against the mock harness; output matches the
  original.
- YAML output has stable field order: `id`, `kind`, `input_schema`,
  `output_schema`, `config`, `children`. Test fails if a future change
  reorders keys.
- Invalid descriptor: a YAML file referencing an unknown `kind` produces
  a `SchemaViolation` error with a clear message naming the unknown
  kind.

## §6 The mock harness

`@foundry/harness-mock` is a first-class citizen. It ships alongside
the real harness and is used by foundry's own tests and by workflow
authors' unit tests.

**Features:**

- Canned responses keyed by input content (exact match, regex, or
  callback).
- Emits the same `ProviderEvent` stream shape as the real harnesses.
- No network calls, ever. A test that asserts network silence fails
  if the mock ever dials out.
- Configurable artificial latency (for testing timeout and streaming
  behavior).
- Declared capability set (so workflows requesting unsupported
  capabilities error cleanly).

**Acceptance**

- The mock harness implements the `Harness` type exactly; a type-level
  assertion in the test suite confirms.
- A test confirms that the mock's emitted events match the shape of
  claude-code's events for the same input (both emit the same
  `ProviderEvent` variants in the same order for a matched fixture).
- A network-silence test (mocking `fetch` and `http` to throw) runs the
  full mock-harness test suite and passes.
- Capability-mismatch test: a workflow requesting a non-existent
  capability on the mock harness errors with a typed `HarnessUnavailable`
  message naming the missing capability.

## §7 The claude-code harness

`@foundry/harness-claude-code` is the alpha's real harness. It wraps
the `claude --print` subprocess that ships with the Claude Code CLI,
authenticated via OAuth on the host (`claude /login`). Foundry never
sees an API key; the CLI owns the token. This is the reference
implementation of the `Harness` contract for real provider work.

**Features:**

- `Provider` impl that spawns `claude --print --output-format stream-json`
  via `node:child_process`. Writes the user prompt on stdin; reads a
  stream of newline-delimited JSON events on stdout.
- Stream parser converts `claude --print`'s JSON event stream into
  foundry `ProviderEvent`s (`content_block_delta`, `message_delta`,
  `tool_use`, `message_stop`, etc.) and forwards them through
  `ctx.emit` without buffering. Partial chunks across fd boundaries
  are handled; malformed JSON is recovered where possible, surfaced
  as `ProviderError` otherwise.
- Subprocess lifecycle: configurable startup timeout (time from spawn
  to first output), stall timeout (max gap between stdout chunks),
  SIGTERM escalating to SIGKILL after a grace period, process registry
  so `ctx.abort` can reach every child. Ported in shape from
  ridgeline v1's `claude.exec.ts`.
- Tool-call loop: on `tool_use` events, the harness dispatches to the
  named `Tool`, validates input against `input_schema`, invokes
  `tool.run`, and posts the result back to the subprocess as a
  tool-result message until the model terminates the turn. Supports
  both foundry-defined tools and Claude Code's built-in named tools
  (`bash`, `text_editor`, `computer_use`) passed through verbatim.
- Malformed-tool-args retry: if the model emits invalid tool args, the
  harness retries up to a configurable bound before surfacing a typed
  `ProviderError`.
- Capability declaration: `['tools', 'streaming', 'system_prompt',
  'skills', 'subagents', 'mcp', 'named_tools']`. The `CapabilityRequest`
  on an `Agent` config carries `{ skills?, subagents?, mcp?,
  named_tools? }`; the harness translates each into the corresponding
  `claude --print` CLI flags (`--skill`, `--subagent`, `--mcp-config`,
  etc.) at spawn time.
- Model selection: `AgentConfig.model` maps directly to `claude
  --print --model <model>` (e.g. `claude-opus-4-7`,
  `claude-sonnet-4-6`, `claude-haiku-4-5-20251001`). The harness does
  not maintain its own model registry; it forwards whatever string the
  workflow author passes.
- Working directory and repo boundary: `claude --print` runs with
  `cwd = ctx.cwd`. Alpha does not ship bwrap or greywall sandboxing;
  the working tree is the trust boundary.
- OAuth state: the harness spawns `claude --print` and assumes the CLI
  is already logged in on the host. On first invocation it runs
  `claude --version` to confirm the CLI is installed; if it is not, or
  if a subsequent spawn emits the "not authenticated" signature on
  stderr, the harness surfaces `HarnessUnavailable` with an actionable
  message pointing the user at `claude /login`. Foundry never reads,
  writes, or proxies OAuth tokens.
- Budget enforcement: per-agent budget limits are tracked by parsing
  token-usage events emitted by `claude --print --output-format
  stream-json`. Exceeding a limit mid-turn surfaces `BudgetExceeded`
  and SIGTERMs the subprocess.

**Acceptance**

- Unit tests against a stubbed subprocess (a fake `spawn` that plays
  back recorded JSON event streams) cover: happy-path streaming, tool
  calls, malformed-args retry, startup timeout, stall timeout, abort
  propagation, and budget exhaustion.
- Fixture-based event parsing test: recorded `claude --print` output
  from a real session is checked into the repo; the parser converts it
  to the expected `ProviderEvent` sequence.
- An integration test, gated on `FOUNDRY_TEST_CLAUDE_LIVE=1` and an
  OAuth-logged-in `claude` CLI being available, runs a single-agent
  workflow end-to-end against `claude-haiku-4-5-20251001` (cheapest,
  fastest available); passes when the agent responds with a summary of
  the input. Skipped in CI unless the env var is set.
- The harness package's `README.md` shows a working two-step workflow
  (script → agent → script) that runs as a test against the stubbed
  subprocess.
- Capability-forwarding test: an agent configured with
  `capabilities: { skills: ['game-dev'] }` produces a spawn invocation
  with the correct `--skill game-dev` flag; verified against the
  stubbed spawn.
- Capability-mismatch test: requesting a capability not in the
  harness's declared set (e.g. a hypothetical `vision` capability the
  CLI does not expose) errors with `HarnessUnavailable`.
- Missing-CLI test: when `claude` is not on PATH, spawning produces a
  `HarnessUnavailable` with the text "Claude Code CLI not found; run
  `claude /login` after installing it"; verified against a mocked
  `spawn` returning `ENOENT`.
- Not-logged-in test: when the subprocess emits the authentication
  failure signature on stderr, the harness surfaces
  `HarnessUnavailable` with the text "Claude Code CLI is not logged
  in; run `claude /login`"; verified via fixture.

## §8 The composite library

`@foundry/workflows-standard` ships composites that turn the primitives
into the patterns people actually need.

**Composites that must exist:**

- `ensemble(specialists, synthesizer)` — fans out N specialist agents in
  parallel, each with a distinct overlay on a shared base prompt, each
  producing structured JSON. A synthesizer agent merges the proposals.
  Supports both structured-JSON and free-form synthesis modes.
- `adversarial(worker, evaluator, options)` — pair a worker with an
  evaluator. Evaluator returns `{ verdict: 'pass' }` or
  `{ verdict: 'fail', feedback }`. On fail, re-run worker with feedback.
  Max retries configurable.
- `research_cycle(gap_analyzer, specialists, synthesizer, max_iterations)`
  — gap-analysis step identifies what is missing, dispatches specialists
  to research each gap, synthesizes findings, repeats until no gaps
  remain or max iterations reached. Findings accumulate across
  iterations; they are not overwritten.
- `refine_loop(initial, refiner, converged, max_iterations)` — given an
  initial output and a refiner agent, iterate until `converged(output)`
  returns true or max reached. Each iteration sees the prior output as
  input.
- `with_feedback` — re-exported from core; listed here for completeness.

**Acceptance**

- Each composite has unit tests against the mock harness covering the
  happy path, one retry path (where applicable), and max-iterations
  termination.
- Composite-of-composites test: `adversarial` wrapping an `ensemble`
  runs end-to-end; the evaluator sees the ensemble's synthesized output;
  retry triggers a full ensemble re-run.
- Round-trip test for every composite: construct → describe → hydrate →
  describe → deep-equal.
- Each composite has a README section with a working code example that
  runs as a test.

## §9 Examples

Three executable example workflows ship in `examples/` and are referenced
from the root README.

- `examples/single-agent/` — a minimal script→agent→script workflow.
  Demonstrates agent resolution, tool dispatch, and event emission.
- `examples/ensemble-synth/` — three specialist agents produce
  proposals; a synthesizer merges. Demonstrates structured-JSON
  ensemble.
- `examples/adversarial-writer/` — a worker agent drafts; an evaluator
  critiques; the worker revises. Demonstrates with_feedback / adversarial.

**Acceptance**

- Each example has its own `README.md` with a working command
  (`pnpm --filter example-name start`).
- Each example's code appears inside the test suite under
  `examples/__tests__/` and runs against the mock harness as part of CI.
- The root README links to each example and shows the one-liner that
  runs it.

## §10 Documentation

- Every public function and type in every package has a JSDoc block with
  purpose, parameters, return, and an `@example`.
- Every package root has a `README.md` with: one-sentence purpose,
  install command, three examples (executed in tests), and a link to
  the API reference.
- The repo root has a `README.md` describing the four layers, the one
  organizing principle (compositional recursion), and the alpha scope.
- `CLAUDE.md` at the repo root documents the agent-facing conventions
  (snake_case, no classes, Result discipline, no secrets).
- A `docs/contracts/` directory holds one markdown file per load-bearing
  contract: `provider.md`, `harness.md`, `step.md`, `serialization.md`,
  `shadow-eval.md`. Future builds refine these without breaking them.

**Acceptance**

- A doc-sync test fails if any exported symbol in any package lacks a
  JSDoc block.
- A link-check test fails if any markdown file in the repo has a broken
  internal link.
- Executable example check: every code fence in `README.md`,
  `examples/*/README.md`, and `docs/contracts/*.md` tagged as
  `\`\`\`ts` or `\`\`\`sh` is extracted and either runs successfully or
  is explicitly marked `ignore`.

## §11 Success criteria (top-level)

The alpha build is complete when all of the following are true:

1. `pnpm install && pnpm build && pnpm test` exits 0 from a fresh clone.
2. All packages listed in §1 are publishable (`pnpm pack` produces a
   tarball that imports cleanly in a fresh project).
3. Every primitive in §3 has: factory test, round-trip test, failure-mode
   test. All pass.
4. The engine overhead benchmark in §4 passes: <5ms per step boundary.
5. The round-trip invariant in §5 passes for every primitive and every
   composite; the composite-of-composites test passes.
6. The mock harness in §6 has zero network traffic during its test
   suite.
7. The claude-code harness in §7 runs the end-to-end integration test
   against a live, OAuth-logged-in `claude` CLI when
   `FOUNDRY_TEST_CLAUDE_LIVE=1`; the unit tests (stubbed subprocess and
   fixture-based stream parsing) pass without the live CLI.
8. Every composite in §8 has unit tests, a round-trip test, and at least
   one integration test that exercises a real harness.
9. All three examples in §9 run as part of CI against the mock harness.
10. The documentation checks in §10 pass.
11. Coverage: foundry-core ≥80%, each harness ≥70%, workflows-standard
    ≥80%.
12. `ProviderEvent` has ≤8 variants; `InvokeRequest` has ≤6 fields;
    foundry-core has zero imports from any `@foundry/harness-*` package;
    no `class`, `extends`, `implements`, `new` for user-defined types
    anywhere in the tree (enforced by a lint rule that fails CI).

## §12 Explicit non-goals

- No `@foundry/harness-claude-api` (direct HTTP to the Anthropic
  Messages API). Alpha uses `claude --print` only. Direct-HTTP lands
  in a later build when a cheap evaluator path is needed.
- No ollama harness.
- No hardened sandboxing (bwrap, greywall) around the subprocess.
  Alpha relies on `claude --print`'s own process and the working-tree
  boundary.
- No OAuth flow management in foundry. The `claude` CLI owns auth;
  foundry assumes a logged-in CLI on the host.
- No ridgeline workflow port. (Alpha builds the framework; a subsequent
  build ports ridgeline v1 onto it.)
- No mindustry UI.
- No `foundry-verify` or `foundry-memory` MCP servers.
- No `foundry-evals` evaluation suite.
- No meta workflows (`lesson_promotion`, `eval_rerun`, `harness_audit`).
- No workflow registry for loading workflows by id across processes.
- No cross-harness mid-execution delegation.
- No Python or other non-TS step scripting.
- No multi-user or distributed execution.
- No telemetry.
