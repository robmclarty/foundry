# example-bug-fix-benchmark

A measurable comparison between three Foundry workflow shapes on the same bug-fixing task. Runs each fixture through three configurations and reports pass rate, average tokens, wall-time, and iterations. Every other example in this repo proves the plumbing works; this one asks whether composition actually buys anything.

## Quick start

From the repo root:

```sh
pnpm --filter example-bug-fix-benchmark start
```

That runs in mock mode: deterministic canned responses produce a passing fix on every cell. The output exercises the full orchestration (script steps, agent steps, ensemble fan-out, refine_loop convergence) without any network I/O, and is a smoke test only — all three configs will report `5 / 5` and look interchangeable. The differences this example is designed to surface only emerge against a real model.

### Against the live Claude Code CLI

With the [Claude Code CLI](https://docs.claude.com/claude-code) installed and authenticated (`claude /login`):

```sh
FOUNDRY_HARNESS=claude-code pnpm --filter example-bug-fix-benchmark start
```

The harness swaps from `harness-mock` to `harness-claude-code`; agents run against `claude-haiku-4-5-20251001` by default via OAuth'd `claude --print` subprocesses. Foundry never sees the token.

To target Opus instead (more capable, ~5-10× the token cost, longer wall-time):

```sh
FOUNDRY_HARNESS=claude-code FOUNDRY_BENCHMARK_MODEL=opus pnpm --filter example-bug-fix-benchmark start
```

## What the three configurations are

| config | shape | iterations | tokens per cell |
|---|---|---|---|
| `single-agent` | one agent sees the bug + test, emits a full fixed source | 1 | ~1× |
| `ensemble-3` | three specialists propose in parallel; synthesizer picks/merges | 1 | ~4× |
| `refine-loop-3` | propose → run test → on failure feed output back to agent, up to 3 iterations | 1..4 | 1..~4× |

All three have the same external signature `Step<string, string>`: input is the fixture name (trace tag only), output is the proposed source.

## Fixture tiers

Fixtures are stratified by difficulty so the comparative table isn't pinned at 100 % / config. The summary reports pass-rate per (config × tier).

| tier | count | what it measures |
|---|---|---|
| `trivial` | 5 | plumbing + a floor: one-liner bugs any modern model solves zero-shot |
| `moderate` | 5 | edge-case bugs where the naive fix passes happy-path assertions but fails a specific edge case surfaced in the test stdout — the signal that rewards `refine-loop` |
| `hard` | 3 | multi-failure-mode bugs with several plausible approaches, where a partially-correct fix passes some but not all assertions — the signal that rewards `ensemble` diversity |

A fixture earns its place only if it differentiates at least two configs. Trivial fixtures are kept because they set the floor; if a run fails a trivial cell, something has drifted in the plumbing.

## How the oracle works

Each fixture is a pair of files under `fixtures/<name>/`:

- `buggy.mjs` — the failing source
- `test.mjs` — a `node:test` suite that imports from `./fix.mjs`

For measurement, the agent's final source is written to a temp directory as `fix.mjs` alongside a copy of `test.mjs`, and `node --test` is run. Exit code 0 is pass, anything else is fail. Inside `refine-loop-3` the same oracle decides convergence, so the loop terminates the moment a fix passes.

## What comes out

- NDJSON engine events on stdout (one `EngineEvent` per line), matching the other examples.
- Sigil-prefixed progress lines (`●` running, `✓` pass, `✗` fail).
- A final ASCII table with one row per `(config × tier)` pair plus a per-config `all` row.
- A single trailing JSON line `{ "benchmark_summary": {...} }` with every cell plus the aggregate — parseable by a wrapper script.

## API

- `run_benchmark()` — runs every cell and returns `{ cells, table, summary_json }`. Honours `FOUNDRY_HARNESS` and `FOUNDRY_BENCHMARK_MODEL` by default.
- `build_mock_runtime()` — builds the default mock harness + model config, used by the smoke test.
- `build_single_agent`, `build_ensemble_3`, `build_refine_loop_3` — the three config builders, each `(fixture, opts) => Step<string, string>`.
- `load_fixtures()` — reads every fixture pair from disk (returns `Fixture[]` with `tier` populated).
- `extract_source(raw)` — the oracle's recovery-tolerant code extractor. Exported for reuse by other examples that need to parse agent-produced source out of free-form prose.
- `build_mock_responses_with_broken_propose(fixture)` — helper for tests: returns a canned-response set where the given fixture's first proposal is deliberately broken, so `refine_loop` actually iterates.

## Status

Pre-alpha (example).
