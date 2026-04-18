# 0001. Stack choice: TypeScript, pnpm, vitest, oxlint, ast-grep, knip, fallow, agnix

- **Status:** accepted
- **Date:** 2026-04-17
- **Deciders:** repo author

## Context

This repo is a scaffold meant to be cloned and specialized. It needs a default stack that:

1. Is optimal for LLM-driven development (abundant training data, tight feedback loops)
2. Works for a solo developer (low maintenance overhead)
3. Covers scripts, CLIs, web servers, and libraries in a single language
4. Has a fast deterministic check pipeline

## Decision

- **Language:** TypeScript on Node 22+ with `--experimental-strip-types` for no-build dev
- **Package manager:** pnpm with workspaces
- **Test runner:** Vitest (colocated tests, v8 coverage)
- **Linters:** oxlint (primary), ast-grep (project-specific structural), agnix (agent configs)
- **Analyzers:** knip (unused deps/exports/files), fallow (dead code, duplication, complexity)
- **Typecheck:** tsc with project references
- **No formatter in the check pipeline.** Editor-on-save.
- **No bundler by default.** Apps add one locally if needed.

## Rationale

The long-form reasoning (why TypeScript beats Python and Go for this use case, why pnpm workspaces beat NX/Turborepo/Yarn for a solo developer, why oxlint + ast-grep split lint responsibilities cleanly, why knip and fallow are complementary rather than duplicative) lived in `docs/trailhead/research-and-design.md` in the upstream scaffold and was removed when deriving Foundry. The choices stand; the upstream Trailhead repo retains the writeup.

## Consequences

### Positive

- Single language across scripts, CLIs, servers, and libraries
- Type system provides the tightest feedback loop available to an LLM
- All linting/analysis runs in parallel via one command, under 10s for fast mode
- Stack is all actively maintained as of 2026, no abandoned tools

### Negative

- Node 22+ requirement excludes older deployment targets. Mitigation: scaffolder could produce a `.nvmrc` override per-app if needed.
- `--experimental-strip-types` is still experimental as of Node 22. Mitigation: falls back to tsx/ts-node trivially if it stabilizes differently.
- Rust-based tools (oxlint, ast-grep, fallow) require binary installation. Mitigation: pnpm's `onlyBuiltDependencies` pins which binaries are allowed to build; CI caches the store.

### Neutral

- Verbose compared to Python. Token cost on LLM generation is higher per line. Mitigated by the type system catching errors without retries — net token cost is lower on non-trivial work.
