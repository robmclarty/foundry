# example-research-cycle

An iterative research loop built on `research_cycle` from `workflows-standard`. A gap analyzer names what is still missing, three specialists (market, technical, legal) investigate each reported gap in parallel, findings accumulate across iterations, and a synthesizer merges the accumulated set once the cycle terminates.

Termination is either `no_gaps` (analyzer returns an empty list) or `max_iterations` (hard ceiling → typed error).

## Install

```sh
pnpm install
```

## Quick start

From the repo root:

```sh
pnpm --filter example-research-cycle start
```

The default input is a product-launch go/no-go question. Pass your own:

```sh
pnpm --filter example-research-cycle start "Should we migrate the ingest pipeline to Kafka?"
```

The example emits NDJSON engine events per line plus design-brief status sigils. The mock harness routes agents by a role-tag prefix in the formatted prompt and returns canned findings — no network I/O.

### Against the live Claude Code CLI

With the [Claude Code CLI](https://docs.claude.com/claude-code) installed and authenticated (`claude /login`):

```sh
FOUNDRY_HARNESS=claude-code pnpm --filter example-research-cycle start "your question"
```

The workflow swaps `harness-mock` for `harness-claude-code`, targets `claude-haiku-4-5-20251001`, and each of the five agents (analyzer + three specialists + synthesizer) runs as its own `claude --print` subprocess. Expect 4-6 subprocess calls per iteration against a live model; watch token cost via the `usage` events on the stream.

## API

- `build_workflow({ harness?, model?, max_iterations? })` — returns the `Step<string, string>` for the cycle.
- `build_mock_harness()` — returns a `Harness` with canned responses for all five roles. The gap analyzer is stateful: it closes over the prior-findings count in the prompt and terminates after two iterations.
- `run_demo(input?, emit?, write?)` — convenience runner.

## Status

Pre-alpha (example). MIT licensed; see the root [LICENSE](../../LICENSE).
