# harness-claude-code

Foundry harness that spawns the `claude --print` subprocess from the Claude Code CLI. OAuth-authenticated on the host; Foundry never touches tokens.

## Install

```sh
pnpm add harness-claude-code
```

## Quick start

The subprocess integration lands in a later phase. This package currently ships as a workspace shell so the alpha's monorepo wiring is uniform.

```ts
import { CLAUDE_CODE_HARNESS_NAME } from 'harness-claude-code'
// future: const harness = make_claude_code_harness(options)
```

## Examples

1. Single agent against `claude-haiku-4-5-20251001` — scheduled for Phase 2.
2. Tool-call loop with a foundry-defined `Tool` — scheduled for Phase 2.
3. Capability forwarding (`--skill`, `--subagent`, `--mcp-config`) — scheduled for Phase 2.

## API

Phase 1 exports a single placeholder:

- `CLAUDE_CODE_HARNESS_NAME` — the branded harness name the future factory will register.

## Status

Pre-alpha (shell). The subprocess wiring arrives in Phase 2 of the alpha build.
