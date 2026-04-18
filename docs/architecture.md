# Architecture

This document explains why the repo is shaped the way it is. If you're an LLM reading this for context: the layout is load-bearing. Don't rearrange it without opening an ADR.

## The four-folder model

```text
apps/       deployable programs
packages/   libraries
tools/      dev-time utilities (check runner, scaffolders)
templates/  scaffold source
```

Separating `apps` from `packages` matters because the rules differ:

- Apps can log, exit, accept CLI args, and have side effects. They're the program.
- Packages are pure-ish — they take input, return output, and don't touch the world. They're importable by other packages and apps.
- Tools are dev-time only. They never ship as part of a deployed artifact.
- Templates are source material for the scaffolder, never executed in place.

The `no-console-in-packages` ast-grep rule exists to keep this boundary sharp. If a package needs to emit diagnostics, it returns them as data or accepts a logger as a parameter.

## Monorepo over polyrepo

A single repo with pnpm workspaces, not a repo per package. Reasons:

1. **One install, one lockfile.** A single `pnpm install` wires everything. The LLM reads one manifest to understand the dependency graph.
2. **Cross-package refactors in one commit.** Renaming a function used by three packages is a single change, not three coordinated PRs.
3. **Shared config is code, not copy-paste.** `@repo/config` exports tsconfig, vitest, oxlint presets; everything consumes them via workspace protocol.
4. **The check command has global context.** Typecheck, lint, and test see every package at once, which means finding cross-cutting mistakes is free.

## pnpm over npm, yarn, or Bun

- **Content-addressable store.** Installing shared dependencies doesn't duplicate them across packages. A monorepo with npm hits gigabyte-scale `node_modules`; the same repo with pnpm is a fraction of that.
- **Strict node_modules.** pnpm's default install layout prevents phantom dependencies — if you import it, it has to be declared. This is exactly the kind of constraint an LLM benefits from; the alternative is a codebase where random imports work until they don't.
- **Workspace protocol.** `"@app/foo": "workspace:*"` is unambiguous. Registry publishes can still happen via changesets if needed, but local-first is the default.
- **Battle-tested at this scale.** Yarn and Bun are both reasonable; pnpm's monorepo story is the most mature as of 2026.

## TypeScript project references

Each package has its own `tsconfig.json` that extends `@repo/config/tsconfig/lib.json` (or `node.json`). The root `tsconfig.json` has no files — just a `references` array.

Why:

- `tsc --build` is incremental. Changing one package doesn't rebuild the world.
- Type boundaries match workspace boundaries. A package can't accidentally import internal types from a sibling.
- The check pipeline can typecheck the whole repo in parallel across references, not sequentially.

The scaffolder updates the root `references` array when a new package is added. If a reference entry is ever out of sync, the check will fail with a clear message.

## The check pipeline

One command (`pnpm check`) runs every static analysis the repo has opinions about. Design principles:

- **Parallel by default.** Independent subprocesses; a slow task doesn't block a fast one.
- **Quiet on success, verbose on failure.** An LLM reading output shouldn't have to filter signal from noise.
- **Fast mode is the default.** `pnpm check` targets < 10s so it runs after every edit. `pnpm check:full` exists for pre-commit.
- **No single-tool shortcuts.** Don't invoke `vitest` directly as the primary feedback loop — that hides typecheck and lint failures. Always go through `pnpm check`.
- **Normalized diagnostics.** Each analyzer's output is reshaped into a single rule / violation / fix / docs record before it reaches stdout. Readers (LLMs and humans) see one format, not eight. `pnpm check:json` emits the same records as NDJSON for harnesses. Contract in ADR 0002.

Details in `tools/check/README.md`.

## Three linters, three layers

| Layer                           | Tool     | What it owns                              |
|---------------------------------|----------|-------------------------------------------|
| General JS/TS correctness       | oxlint   | ~720 rules from ESLint + plugins, fast    |
| Project-specific structure      | ast-grep | repo-specific patterns (no class, etc.)   |
| Agent config                    | agnix    | CLAUDE.md, SKILL.md, MCP configs          |

Plus the analyzers:

| Concern                         | Tool      | When                                            |
|---------------------------------|-----------|-------------------------------------------------|
| Unused files/deps/exports       | knip      | `check:full` — slow but thorough                 |
| Dead code / duplication / cycles| fallow    | `check:full` — Rust-fast, zero-config            |
| Second-opinion typecheck        | tsgo      | every mode — non-blocking until TS 7 GA (ADR 0003) |
| Type-aware lint                 | tsgolint  | `check:full` — 59/61 typescript-eslint rules     |

No duplication between layers. If oxlint has a rule, we use that, not an ast-grep rule. If ast-grep can't express something, we use TypeScript types or a runtime check.

## Conventions live in linters, not in CLAUDE.md

Every style rule this repo enforces is in `tools/ast-grep/rules/` or `.oxlintrc.json`. The CLAUDE.md is intentionally free of "use snake_case" style instructions — those belong to deterministic tools that run faster than asking the model to remember.

Research from humanlayer.dev (Nov 2025) showed that LLM instruction-following degrades roughly linearly with instruction count past ~150 instructions for frontier thinking models, and exponentially for smaller models. Every sentence in CLAUDE.md that a linter could handle is a sentence the LLM doesn't have budget for on something only context can teach.

## Adaptive mechanisms

Three escalating levels:

1. **Lesson** (`docs/lessons.md`) — cheap, always appropriate, records what confused you
2. **Rule** (`tools/ast-grep/rules/<id>.yml`) — when a pattern will repeat and is structurally detectable
3. **Decision** (`docs/decisions/<n>-<slug>.md`) — when the layout itself was wrong

Each level requires more justification than the last. Lessons cost seconds; rules cost minutes and commit to a long-term constraint; decisions require human review.

The `.claude/skills/` directory has one skill per mechanism — `post-friction-lesson`, `propose-ast-grep-rule`, and (for layout-level changes) the ADR workflow under `docs/decisions/`. `mine-ast-grep-rules` is a batch helper that promotes the lessons log into new rules when a pattern has hit the three-evidence threshold. An LLM that hits friction should reach for the cheapest skill that fits.

## What's deliberately missing

- **A formatter.** Format on save in your editor (Prettier, Biome, or whatever); the check pipeline doesn't care. Adding formatting to `pnpm check` slows it down for no signal.
- **A bundler.** Node 22+ runs TypeScript directly via `--experimental-strip-types`. Unless you're shipping to a browser, you don't need one. If you are, the relevant app adds its own Vite/esbuild/etc. config locally.
- **A build step for dev.** `node --experimental-strip-types` on source is the dev loop. The `build` script per-package compiles for publish or deploy; normal iteration doesn't require it.
- **A CI config.** Left to the consuming project. The recommended pattern is one job per check mode: `check:full` on PR, `check` on push to feature branches.
- **A database layer.** Add it per-app via Drizzle (or whatever) in the app's own manifest. The repo is stack-agnostic below the TypeScript layer.
- **Visual and accessibility linting in the default pipeline.** Presets live under `tools/visual/` and are activated per-app by the `add-visual-linting` skill; the target app gets a `check:visual` script and installs the concrete deps. Keeping Playwright/Stylelint/axe out of the root `pnpm check` is what lets the fast mode stay sub-10-second on every clone. Remove `tools/visual/` if the whole repo is CLI-only.
