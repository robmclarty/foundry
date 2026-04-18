# example-single-agent

A minimal Foundry workflow: `script → agent → script`, wired to the in-process mock harness. Demonstrates that the primitive surface, engine, and harness-mock compose into a runnable program end-to-end.

## Install

```sh
pnpm install
```

## Quick start

From the repo root:

```sh
pnpm --filter example-single-agent start
```

This emits structured engine events on stdout and prints the final workflow output. No network I/O; the harness returns canned responses.

### Against the live Claude Code CLI

With the [Claude Code CLI](https://docs.claude.com/claude-code) installed and authenticated (`claude /login`):

```sh
FOUNDRY_HARNESS=claude-code pnpm --filter example-single-agent start "your text here"
```

The workflow swaps `harness-mock` for `harness-claude-code`, and the summarizer agent runs against `claude-haiku-4-5-20251001` via an OAuth'd `claude --print` subprocess. Foundry never sees the token.

## Examples

1. `build_workflow()` constructs the sequence.
2. `run_demo()` runs it against a mock harness and streams events.

## API

- `build_workflow()` — returns a `Step<string, string>` that normalizes input, invokes the mock summarizer agent, then stamps the result.
- `run_demo(input?)` — convenience runner that builds the workflow, runs it, and logs events.

## Status

Pre-alpha (example).
