# example-ensemble-synth

Three reviewer agents critique a draft in parallel; a synthesizer agent merges their feedback. Uses `ensemble` from `@foundry/workflows-standard`, the `mock` harness, and foundry-core's engine.

## Install

```sh
pnpm install
```

## Quick start

From the repo root:

```sh
pnpm --filter example-ensemble-synth start
```

The example emits one NDJSON engine event per line plus design-brief-styled status lines (`\u25CF` running, `\u2713` success, `\u2717` failure). No network I/O — the mock harness returns canned responses.

## Examples

1. `build_workflow()` constructs the ensemble (`review_panel`).
2. `run_demo()` runs it against the mock harness and prints a single recommendation line.
3. Pass your own draft: `pnpm --filter example-ensemble-synth start "your draft here"`.

## API

- `build_workflow()` returns a `Step<string, string>` that fans three specialist agents (`structure`, `clarity`, `tone`) out in parallel, then pipes their joined output to a synthesizer agent.
- `build_mock_harness()` returns the `Harness` with one canned response per specialist prefix (`STRUCTURE:`, `CLARITY:`, `TONE:`, `MERGE:`).
- `run_demo(input, emit, write)` runs the workflow end-to-end. `emit` receives every `EngineEvent`; `write` receives the sigil-prefixed status lines.

## Status

Pre-alpha (example). MIT licensed; see the root [LICENSE](../../LICENSE).
