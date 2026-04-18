# harness-claude-code

Foundry harness that wraps the `claude --print` subprocess from the Claude Code CLI. OAuth-authenticated on the host; Foundry never touches tokens. Stream-json events are parsed into `ProviderEvent`s without buffering, `Tool` declarations are dispatched in-process via a stdin loop, and per-agent budgets tear the subprocess down when exceeded.

## Install

```sh
pnpm add harness-claude-code
```

Prerequisites:

- `claude` on `PATH` — install the [Claude Code CLI](https://docs.claude.com/claude-code)
- `claude /login` — the harness authenticates through the CLI's OAuth flow; Foundry never sees the token
- Node.js 22+

## Quick start

A three-step workflow: trim the input (script) → summarize via Claude (agent) → stamp a prefix (script). This is the same example that runs in `src/readme-quickstart.test.ts` against a stubbed subprocess, so if the code below ever drifts from what the published exports support, the test fails.

```ts
import {
  agent,
  make_context,
  run,
  sequence,
  step,
  type Step,
} from 'foundry-core'
import { make_claude_code_harness, CLAUDE_CODE_HARNESS_NAME } from 'harness-claude-code'

const prepare = step<string, string>('prepare', async (raw) => raw.trim())

const summarize = agent<string, string>({
  id: 'summarize',
  harness: CLAUDE_CODE_HARNESS_NAME,
  model: 'claude-haiku-4-5-20251001',
  system: 'Summarize the user input in one sentence.',
})

const stamp = step<string, string>('stamp', async (summary) => `SUMMARY: ${summary}`)

const children: readonly Step<unknown, unknown>[] = [
  prepare as Step<unknown, unknown>,
  summarize as Step<unknown, unknown>,
  stamp as Step<unknown, unknown>,
]
const workflow = sequence<string, string>('quickstart', children)

const harness = make_claude_code_harness()
const ctx = make_context({ harnesses: [harness] })
const result = await run(workflow, 'hello world, a long document...', ctx)
```

## Examples

1. **Single agent.** `make_claude_code_harness()` with no options, one agent, one `run`. See the Quick start above.
2. **Tool-call loop.** Declare a foundry-side `Tool` on the agent; the harness opens stream-json input, dispatches `tool_use` events in-process, and posts `tool_result` back on stdin. See `src/tool-loop.ts` and its tests.
3. **Capability forwarding.** `capabilities: { skills: ['game-dev'] }` maps to `--skill game-dev`. `subagents`, `mcp`, and `named_tools` map the same way. See `src/capabilities.ts` and the JSDoc on `build_claude_invocation`.
4. **Budget enforcement.** The harness parses `usage` events from the CLI and records them into `ctx.budget`; when the budget is exhausted it SIGTERMs the subprocess and returns `BudgetExceeded`.
5. **Abort propagation.** `ctx.abort` cascades into `SIGTERM` followed by `SIGKILL` after `sigkill_grace_ms`. No orphan processes.

## API

All exports live in `src/index.ts`:

- `make_claude_code_harness(options?)` — build a `Harness` backed by `claude --print`.
- `ClaudeCodeHarnessOptions` — spawn factory, binary name, startup/stall/SIGKILL grace timeouts, malformed-tool ceiling, capability override.
- `CLAUDE_CODE_HARNESS_NAME` — the branded harness name the factory registers by default.
- `CLAUDE_CODE_CAPABILITIES` — the capability set the harness declares.
- `CLAUDE_CODE_BUILTIN_TOOLS` — names the Claude Code CLI handles natively (`bash`, `text_editor`, `computer_use`).
- `MISSING_CLI_MESSAGE`, `NOT_LOGGED_IN_MESSAGE`, `AUTH_FAILURE_SIGNATURES` — user-facing recovery strings surfaced as `HarnessUnavailable` reasons.
- `ClaudeProcess`, `ProcessExit`, `SpawnArgs`, `SpawnFn` — types for injecting a custom spawn factory (tests, alternate binaries).

## Testing

Unit and fixture tests run with a stubbed `SpawnFn`; no subprocess is ever spawned in CI. The live integration test is opt-in:

```sh
FOUNDRY_TEST_CLAUDE_LIVE=1 pnpm -F harness-claude-code test
```

## Status

Alpha. The subprocess wiring, stream parser, tool loop, and error surface are all in place; the design is pinned by the shared fixtures in `harness-mock` so both harnesses emit the same `ProviderEvent` sequence for a matched input.

## License

MIT. See [`LICENSE`](../../LICENSE) at the repo root.
