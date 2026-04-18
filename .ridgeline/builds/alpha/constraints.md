# Foundry — Alpha Constraints

*Hard limits on the alpha implementation. Everything in this document is
load-bearing; violating any of it breaks the contract. The planner uses this
document to scope and sequence phases. The builder treats it as
non-negotiable.*

## Language and runtime

- **TypeScript 5.9 or later, strict mode.** `strict: true`,
  `noImplicitAny: true`, `noUncheckedIndexedAccess: true`,
  `exactOptionalPropertyTypes: true`. Non-negotiable.
- **Node 22 or later.** No polyfills for older runtimes. No support for
  Node <22 in any package.
- **ESM only.** No CJS dual builds. Every package is `"type": "module"`.
- **No browser-only APIs in `foundry-core`.** Core must run in Node and in
  edge-runtime workers. `fetch` is the HTTP client (Node 22 has it
  native).
- **No JSX in any alpha package.** The UI that would use it (mindustry) is
  not in alpha scope.

## Monorepo structure

- **pnpm workspaces.** No npm, no yarn, no bun for the project-level
  toolchain. Contributors may use any runtime for scripts, but
  project-level operations go through `pnpm`.
- **Packages live under `packages/`.**
  - `packages/foundry-core/`
  - `packages/harness-mock/`
  - `packages/harness-claude-code/`
  - `packages/workflows-standard/`
- **Examples live under `examples/`.** Each example is its own directory
  with its own `package.json` that depends on the workspace packages.
- **No Turbo, Nx, or other build orchestrator in alpha.** Plain `pnpm -r`
  recursive scripts.
- **No git submodules.** Everything ships in one repo.
- **Changesets** (`@changesets/cli`) for versioning. Every PR touching a
  package includes a `.changeset/*.md` entry.

## Style

- **Functional and procedural. No classes for user-defined types.** No
  `class`, `this`, `extends`, `implements`, or `new X()` for anything
  foundry defines. External APIs (Node built-ins, third-party SDKs) that
  require classes are OK at the adapter boundary; wrap them in functional
  interfaces before re-exporting.
- **Plain data over objects-with-methods.** A `Step` is a plain object
  with properties and function-valued fields. Not a class instance.
- **Pure functions at module boundaries.** Side effects travel via
  context (`ctx.emit`, `ctx.logger`, `ctx.git`). Modules do not hold
  hidden state. No module-level caches, singletons, or process-wide
  registries.
- **Tagged unions for results.** `Result<T> = { ok: true; value: T } | {
  ok: false; error: StepError; partial?: unknown }`. Never throw across
  step boundaries. Exceptions inside a step's `run` must be caught and
  converted to `{ ok: false, error }`.
- **Tagged unions for errors.** `StepError = BudgetExceeded |
  HarnessUnavailable | SchemaViolation | Timeout | ProviderError |
  CompositeChildFailed | UserAborted`. No `Error` instances with string
  discrimination.
- **Immutability by default.** Prefer `readonly` fields, `ReadonlyArray`,
  `ReadonlyMap`. Mutate only when measured necessary (hot loops, large
  buffers) with a comment explaining why.

## Naming

- **snake_case** for variables and functions: `build_phase`, `run_step`.
- **PascalCase** for types and type parameters: `Step`, `HarnessName`,
  `TResult`.
- **SCREAMING_SNAKE_CASE** for constants:
  `DEFAULT_STALL_TIMEOUT_MS`, `MAX_PARALLEL_STEPS`.
- **kebab-case** for package names, directory names, file names:
  `harness-claude-code`, `ensemble-synth.ts`.
- **Verbs for functions, nouns for data.** `run_step`, not `step_runner`.
  `Step`, not `Stepper`.
- **Branded or nominal types where identity matters.** `HarnessName`,
  `ProviderName`, `StepId` are not `string`.

## Architecture

- **Provider contract is minimal and stable.** `InvokeRequest` has at
  most 6 fields. `ProviderEvent` has at most 8 variants. Expanding
  either requires a version bump and an explicit justification in the
  changeset. Enforced by `packages/foundry-core/__tests__/contract.test.ts`.
- **Core has zero dependencies on harnesses.** `foundry-core` imports
  nothing from any `@foundry/harness-*` package. Harnesses import from
  core. One-way dependency, enforced by a CI check.
- **Harnesses do not know about each other.** A harness is a leaf
  module. Cross-harness coordination happens at the framework layer via
  composition operators.
- **No implicit global state.** Everything lives in a `Context` object
  passed explicitly. No module-level caches, singletons, or
  process-wide registries.
- **One execution path.** The engine is a single function
  `run(step, input, ctx)`. No alternative execution backends, no
  pluggable runners, no strategy-pattern gymnastics.
- **Scoped child contexts.** When the engine recurses into a composite's
  children, it passes a *scoped* child context (sub-budget, prefixed
  logger, linked abort signal). It does not pass the parent's context
  through directly. This is non-negotiable; flat context kills
  recursion.
- **shadow_eval is pure-filesystem only.** The primitive's contract
  forbids workflows that mutate state outside the repo. Rollback uses
  git checkpoints. Workflows that touch external state (databases, APIs,
  SaaS side effects) cannot use `shadow_eval`; the primitive errors at
  construction.

## Dependencies

- **foundry-core depends on:** `zod` (schemas), `yaml` (serialization).
  Nothing else at runtime. `vitest`, `oxlint`, `@changesets/cli`, and
  `typescript` are devDependencies.
- **harness-mock depends on:** `foundry-core`. Nothing else at runtime.
- **harness-claude-code depends on:** `foundry-core`. Nothing else at
  runtime — it spawns the `claude` CLI via `node:child_process` and
  parses newline-delimited JSON from stdout. No `@anthropic-ai/sdk`,
  no HTTP client, no vendored auth code. The `claude` CLI is a
  host-system prerequisite, not an npm dependency; the harness
  README documents how to install and log in.
- **workflows-standard depends on:** `foundry-core`. Nothing else at
  runtime. (It does not import from any harness; composites are
  harness-agnostic.)
- **No utility grab-bags.** No `lodash`, no `radash`, no `es-toolkit`,
  no `ramda`. If a small utility is needed, inline it (under 20 lines;
  if longer, rethink).
- **No observability frameworks baked in.** Emit events. Ship a default
  console logger. Integration with OpenTelemetry, pino, or winston is
  the consumer's problem.
- **Adding a runtime dependency requires a written justification in the
  PR.** One sentence minimum; the changeset entry is the place.

## File layout inside each package

- `src/` — source TypeScript.
- `src/__tests__/` or colocated `*.test.ts` — unit tests. Prefer
  colocated: `src/engine/run.ts` has `src/engine/run.test.ts` next to it.
- `src/index.ts` — the package's public entry. Only symbols exported
  here are part of the public API.
- `README.md` at the package root.
- `package.json` with `"exports"` declarations for ESM-only consumers.
- `tsconfig.json` extending the workspace root `tsconfig.base.json`.
- `vitest.config.ts` for package-local test configuration.
- No `dist/` committed to git; `dist/` is gitignored and built by CI.

## Testing

- **Vitest.** Single test runner across all packages.
- **Unit tests live next to source.** Colocated preferred
  (`src/engine/run.test.ts`); `src/__tests__/` acceptable for
  cross-cutting suites.
- **Mock harness is a first-class citizen.** Ships in `packages/harness-mock/`
  alongside the real harnesses.
- **Every primitive has a round-trip test.** Construct, `describe`,
  `hydrate`, `describe`, deep-equal. No exceptions.
- **Coverage: 80% for `foundry-core` and `workflows-standard`; 70% for
  each harness package.** Measured by vitest's v8 coverage reporter.
  Regressions fail CI.
- **No snapshot tests for logic.** Snapshots are acceptable only for
  string-shaped output (generated markdown, YAML, CLI help text) and
  must be reviewed on every diff.
- **Integration tests that require a live `claude` CLI** are gated on
  `FOUNDRY_TEST_CLAUDE_LIVE=1` and skipped without it. They run
  locally and in a protected CI branch, not on every PR. CI runs the
  stubbed-subprocess and fixture-based tests unconditionally; the
  live-CLI suite requires an opt-in runner.
- **Every code fence in documentation is either executed in a test or
  marked `ignore`.** Enforced by an executable-examples test.

## Error handling

- **Every failure mode is a typed error variant.** No `Error` with
  string discrimination. No thrown exceptions crossing step boundaries.
- **Errors include enough context to debug from a log line.** At
  minimum: step id, phase, input schema name, harness name if relevant,
  original cause.
- **Abort signals are respected within 5 seconds.** Every long-running
  step (agent call, HTTP request, file I/O) checks `ctx.abort.aborted`
  and propagates cancellation.
- **Panics are test failures.** Any uncaught exception, any unhandled
  promise rejection in the test suite fails the test. Monitored by a
  vitest global setup.

## Performance

- **No synchronous filesystem I/O in hot paths.** All file operations
  use `node:fs/promises`.
- **Parallel composites use `Promise.allSettled`, not `Promise.all`.**
  One child's failure must not cancel siblings.
- **Streaming is preserved end-to-end.** Provider streaming events reach
  `ctx.emit` without buffering. No intermediate array accumulation of
  events.
- **Engine overhead target: <5ms per step boundary.** Measured by a
  benchmark test; regressing fails CI.

## Documentation

- **Every exported function and type has a JSDoc block.** Purpose,
  parameters, return, at least one `@example`. This is what shows up in
  editors; it is the API.
- **Every package has a README at the root.** One-sentence purpose,
  install, three examples (executed as tests), a link list. No "coming
  soon" sections.
- **Examples are executable.** Every code block in `README.md` and
  `docs/` that claims to run must be part of the test suite.

## Writing style (for docs, commits, comments)

- **Prose, not bullet-vomit.** Comments and documentation prefer full
  sentences. Lists are used when the content is genuinely enumerable,
  not to decorate prose.
- **Limit em-dash usage.** Colons, semicolons, parentheses, and commas
  do most of the work.
- **No LLM tells.** Remove "comprehensive," "robust," "seamless,"
  "leverages," "delve into," and similar filler.
- **Commit messages use imperative mood.** "Add ensemble composite,"
  not "Added ensemble composite." Body explains why, not what.
- **Comments explain why, not what.** If a comment says what the code
  does, delete it and rewrite the code.

## CI and process

- **Main branch is protected.** All changes via PR. Even solo.
- **CI blocks on**: `pnpm install`, typecheck, lint (oxlint),
  unit tests, build, packaged-export check, executable-examples check,
  coverage thresholds.
- **No force-pushes to main.** Ever.
- **No `--no-verify` on commits.** Hooks are enforced.

## Repository hygiene

- **`.gitignore`** excludes: `node_modules`, `dist`, `.turbo`, `.nx`,
  `coverage`, `.DS_Store`, `*.log`, `.env*` (except `.env.example`).
- **`.npmignore`** per package excludes source maps and tests from
  published tarballs; includes `dist/` and `README.md`.
- **No secrets in the repo.** `.env.example` ships; real `.env` is
  gitignored.

## Intellectual property and distribution

- **MIT license across all packages.** `LICENSE` at repo root;
  per-package licenses reference the root file.
- **Foundry is personal OSS.** No Minga-proprietary code, no
  Minga-specific assumptions.
- **npm publish scope: `@foundry/`.** Core publishes as `foundry-core`
  (unscoped placeholder for now; rename at first publish if the scope
  is secured). Harnesses and workflows publish as
  `@foundry/harness-*` and `@foundry/workflows-standard`.

## Operational

- **Single-node execution.** No clustering, job queues, or Redis.
- **Git is assumed.** `checkpoint` primitive writes with `git tag` or
  `git commit`; non-git repos are not supported.
- **Environment variables for secrets only.** Everything else is
  config files. Alpha does not consume any API-key secrets — the
  `claude` CLI owns OAuth state on the host. The only env vars foundry
  reads are test-gating flags (e.g. `FOUNDRY_TEST_CLAUDE_LIVE=1`) and
  optional log-level overrides.
- **No telemetry.** If foundry ever collects usage data, it is opt-in,
  anonymous, and documented.

## Out of scope (do not add, even if tempting)

- `@foundry/harness-claude-api` (direct HTTP to the Anthropic Messages
  API). Alpha is OAuth-only via `claude --print`. Direct-HTTP arrives
  later when a cheap evaluator path is needed.
- Ollama harness.
- Hardened sandboxing (bwrap, greywall, seccomp profiles) around the
  subprocess. Alpha uses `claude --print`'s own process model plus the
  working-tree boundary.
- Managing the OAuth flow. The `claude` CLI owns login; foundry never
  reads, writes, or proxies tokens.
- Ridgeline workflow port.
- Mindustry UI.
- `foundry-verify` and `foundry-memory` MCP servers.
- `foundry-evals` evaluation suite.
- Meta workflows (`lesson_promotion`, `eval_rerun`, `harness_audit`).
- Workflow registry for cross-process loading.
- Cross-harness mid-execution delegation.
- Python or non-TS step scripting.
- Distributed or multi-user execution.
- Persistent workflow state beyond git.
- Browser-embedded engine.

## Check Command

The single mechanical gate for a passing phase. All of it must exit 0.

```bash
pnpm install --frozen-lockfile && pnpm -r typecheck && pnpm -r lint && pnpm -r test --run && pnpm -r build && pnpm -r pack --pack-destination /tmp/foundry-pack-check
```
