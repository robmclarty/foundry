# Phase 2: Claude Code Harness

## Goal

Deliver the alpha's real harness so Foundry becomes useful against live model
traffic. `@foundry/harness-claude-code` wraps the `claude --print` subprocess
that ships with the Claude Code CLI, translates the CLI's newline-delimited
JSON event stream into foundry `ProviderEvent`s without buffering, runs the
tool-call loop, forwards capability requests into the correct CLI flags at
spawn time, and enforces per-agent budgets by parsing token-usage events.
Foundry never sees an API key; the `claude` CLI owns OAuth on the host, and
the harness surfaces actionable `HarnessUnavailable` errors when the CLI is
missing from PATH or not authenticated.

Thoroughness matters here because this is where the real-world failure surface
lives. The subprocess lifecycle has to handle startup timeout, stall timeout,
SIGTERM-escalating-to-SIGKILL after a grace period, and a process registry so
`ctx.abort` reaches every live child. The stream parser has to reassemble
partial JSON chunks across fd boundaries and recover from recoverable
malformed JSON while surfacing unrecoverable cases as `ProviderError`. The
tool-call loop has to dispatch to foundry-defined `Tool`s, validate their
input against the tool's `input_schema`, invoke `tool.run`, post results back
to the subprocess until the model ends the turn, and retry malformed args up
to a bounded ceiling before giving up. Budget exhaustion mid-turn must
SIGTERM the subprocess and surface `BudgetExceeded`.

Correctness is proved without a live CLI during ordinary CI: a stubbed
`child_process.spawn` plays back recorded JSON event streams to cover
happy-path streaming, tool calls, malformed-args retry, startup and stall
timeouts, abort propagation, budget exhaustion, capability forwarding,
missing CLI, and not-logged-in. A single opt-in integration test, gated on
`FOUNDRY_TEST_CLAUDE_LIVE=1`, runs a single-agent workflow end-to-end
against `claude-haiku-4-5-20251001` (cheapest, fastest available) for
contributors who have an authenticated CLI on hand. The milestone at the end
of this phase is the first real-AI demo running locally against live Claude,
while CI stays green on the stubbed suite unconditionally.

## Context

Phase 1 locked the framework contract: the `Harness` type, the `Tool` shape,
the `ProviderEvent` union, the `Context` carrying `abort`/`budget`/`emit`,
the `StepError` variants including `HarnessUnavailable`/`Timeout`/
`ProviderError`/`BudgetExceeded`/`UserAborted`, and the event-shape fixture
that the mock harness emits. This phase implements a second `Harness` that
matches the same contract against real subprocess traffic, with the mock's
fixture as a reference target so the two harnesses emit the same variants in
the same order for a matched input.

The `harness-claude-code` package shell already exists from Phase 1
(`package.json`, `tsconfig.json`, `vitest.config.ts`, README skeleton,
minimal `src/index.ts`). This phase replaces the shell's public entry with
the real implementation. Runtime dependencies stay at `foundry-core` only —
no `@anthropic-ai/sdk`, no HTTP client, no vendored auth code. The `claude`
CLI is a host-system prerequisite documented in the package README, not an
npm dependency.

No CI workflow file exists yet, and no coverage gates are enforced; those
land in Phase 3 alongside the publication gates. For this phase, the
mechanical contract is the project's existing `pnpm check` pipeline staying
green plus the spec's Check Command (`pnpm install --frozen-lockfile &&
pnpm -r typecheck && pnpm -r lint && pnpm -r test --run && pnpm -r build &&
pnpm -r pack --pack-destination /tmp/foundry-pack-check`) exiting 0.

## Acceptance Criteria

1. `@foundry/harness-claude-code` exports a `Harness` whose declared
   capability set is exactly `['tools', 'streaming', 'system_prompt',
   'skills', 'subagents', 'mcp', 'named_tools']`. A type-level assertion
   confirms the exported harness is assignable to `foundry-core`'s
   `Harness` type.
2. The harness spawns `claude --print --output-format stream-json` via
   `node:child_process`, writes the user prompt on stdin, and reads
   newline-delimited JSON events from stdout. A unit test against a
   stubbed `spawn` confirms the invocation shape (argv, env, cwd).
3. A stream parser converts the `claude --print` event stream into
   foundry `ProviderEvent`s (at minimum `content_block_delta`,
   `message_delta`, `tool_use`, `message_stop`, and their peers) and
   forwards them through `ctx.emit` without intermediate array
   accumulation. A subscribe-early test proves events reach subscribers
   in streaming order.
4. A fixture-based parser test checks a recorded `claude --print`
   output into the repo under the harness package and asserts the
   parser produces the expected `ProviderEvent` sequence. The fixture's
   event sequence matches the shape codified by the mock harness's
   fixture from Phase 1.
5. Partial-chunk resilience: a test delivers JSON events split across
   arbitrary byte boundaries on stdout and confirms parsing without data
   loss. Malformed JSON that is recoverable is recovered; unrecoverable
   malformed JSON surfaces `ProviderError` with a message naming what
   could not be parsed.
6. Unit tests against a stubbed subprocess cover each of: happy-path
   streaming (events flow end-to-end), tool-use dispatch with valid
   args, malformed-args retry exhausting the configurable bound and
   surfacing `ProviderError`, startup timeout firing before any output,
   stall timeout firing on silence between chunks, abort propagation
   via `ctx.abort` terminating the subprocess within 5 seconds, and
   budget exhaustion surfacing `BudgetExceeded` with the subprocess
   SIGTERMed.
7. The tool-call loop dispatches to a foundry-defined `Tool`, validates
   input against the tool's `input_schema` (producing `SchemaViolation`
   on mismatch), invokes `tool.run`, and posts the `Result` back to the
   subprocess as a tool-result message, continuing until the model
   terminates the turn. A second test passes through Claude Code's
   built-in named tools (`bash`, `text_editor`, `computer_use`) verbatim
   without wrapping.
8. Subprocess lifecycle: SIGTERM is sent on abort; if the child does
   not exit within the configurable grace period, SIGKILL follows; a
   process registry is maintained so a single `ctx.abort.abort()` call
   reaches every live child. A test verifies the SIGTERM→SIGKILL
   escalation path.
9. Capability forwarding: an `Agent` configured with `capabilities:
   { skills: ['game-dev'] }` produces a stubbed-spawn invocation
   carrying the `--skill game-dev` flag. Equivalent tests cover the
   `--subagent`, `--mcp-config`, and named-tool flag translations. A
   model-selection test confirms `AgentConfig.model` maps directly to
   `claude --print --model <model>`.
10. Capability-mismatch: requesting a capability not in the declared set
    surfaces `HarnessUnavailable` naming the missing capability.
11. Missing-CLI: with a mocked `spawn` returning `ENOENT`, the harness
    surfaces `HarnessUnavailable` whose message contains "Claude Code
    CLI not found" and points the user at `claude /login` after
    installing it.
12. Not-logged-in: with a stubbed subprocess writing the authentication
    failure signature to stderr, the harness surfaces
    `HarnessUnavailable` whose message contains "Claude Code CLI is not
    logged in" and instructs the user to run `claude /login`.
13. Budget enforcement: parsing token-usage events while a per-agent
    `BudgetLimit` is attached causes the harness to SIGTERM the
    subprocess mid-turn and return `BudgetExceeded` when the limit is
    exceeded; verified against a stubbed event stream that crosses the
    threshold.
14. Working directory: `claude --print` spawns with `cwd = ctx.cwd`;
    a test confirms the cwd argument is plumbed correctly.
15. An integration test gated on `FOUNDRY_TEST_CLAUDE_LIVE=1` runs a
    single-agent workflow end-to-end against
    `claude-haiku-4-5-20251001` and passes when the agent responds
    with a non-empty summary of the input. The test is skipped (not
    failed) when the env var is unset.
16. A network-silence test mocks `fetch`, `node:http`, and `node:https`
    to throw on invocation; the full `harness-claude-code` stubbed
    test suite passes with zero calls to any of them. (The harness
    never dials HTTP directly; it only spawns the CLI.)
17. The `harness-claude-code` README follows the design brief's README
    skeleton (Install, Quick start, Examples, API, Status) and contains
    a working two-step workflow (script → agent → script) that is
    extracted and executed as a test against the stubbed subprocess.
18. The harness package's runtime dependency list in `package.json`
    contains `foundry-core` only. A test asserts no `@anthropic-ai/sdk`,
    no HTTP client, and no vendored auth code appears in dependencies.
19. The project's existing `pnpm check` pipeline and the spec's Check
    Command both exit 0 after this phase lands. The Phase 1
    dependency-direction test still confirms `foundry-core` imports
    nothing from `@foundry/harness-claude-code`.
20. No `class`, `extends`, `implements`, or user-defined `new` appears
    in the harness source; the existing ast-grep rules stay green
    across the new code.

## Spec Reference

- §7 — the Claude Code harness in full: subprocess spawn and lifecycle,
  stream parser with partial-chunk resilience and malformed-JSON
  handling, tool-call loop including foundry-defined tools and Claude
  Code's built-in named tools, malformed-args retry, capability
  declaration and forwarding via CLI flags, model forwarding,
  working-directory boundary, OAuth ownership by the CLI, missing-CLI
  and not-logged-in error signatures, and budget enforcement via
  parsed token-usage events.
- §10 — JSDoc on every public symbol, package README following the
  skeleton, executable two-step example in the README.
- §11 item 7 — stubbed-subprocess and fixture-based stream parsing tests
  pass without the live CLI; the live-gated integration test runs
  against `claude-haiku-4-5-20251001` when `FOUNDRY_TEST_CLAUDE_LIVE=1`
  is set.
- §11 item 12 — `ProviderEvent` variant cap and no-class lint remain
  green across the new surface.
- §12 — non-goals bound this harness: no direct HTTP path, no ollama
  harness, no hardened sandboxing, no OAuth flow management by foundry.
