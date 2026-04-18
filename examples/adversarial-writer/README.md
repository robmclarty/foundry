# example-adversarial-writer

A writer drafts a one-paragraph summary, a judge critiques it, and — on a failed verdict — the composite re-runs the writer with feedback threaded through. Uses `adversarial` from `@foundry/workflows-standard` against the `mock` harness.

## Install

```sh
pnpm install
```

## Quick start

From the repo root:

```sh
pnpm --filter example-adversarial-writer start
```

The example emits one NDJSON engine event per line plus design-brief-styled status lines (`\u25CF` running, `\u2713` success, `\u2717` failure). No network I/O — the mock harness returns canned responses.

## Examples

1. `build_workflow()` constructs the adversarial composite (`reviewed_summary`).
2. `run_demo()` runs it end-to-end and prints the judged summary.
3. Pass your own subject: `pnpm --filter example-adversarial-writer start "your subject"`.

## API

- `build_workflow()` returns a `Step<string, string>` containing the worker (writer agent) and evaluator (judge agent) wired into `adversarial`. `max_retries: 3`.
- `build_mock_harness()` returns the `Harness`. The judge fails the first draft ("hedged, imprecise verbs") and passes the revised draft.
- `run_demo(input, emit, write)` runs the workflow end-to-end. `emit` receives every `EngineEvent`; `write` receives the sigil-prefixed status lines.

## Status

Pre-alpha (example). MIT licensed; see the root [LICENSE](../../LICENSE).
