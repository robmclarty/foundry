# CLAUDE.md

You are working in **Foundry**, a pnpm workspace for the Foundry articulation-layer framework (compositional recursion for agentic workflows). The layout is optimized for LLM-driven development. Everything below is deliberate. If something stops being true, update this file or `docs/architecture.md` in the same commit.

## What this repo is

Foundry is pre-alpha. The full alpha brief (spec, shape, design, constraints, taste) is checked in under `.ridgeline/builds/alpha/` and is the authoritative source for what goes into `packages/foundry-core`, `packages/harness-mock`, `packages/harness-claude-code`, `packages/workflows-standard`, and `examples/`. Primary work is this project's own code under `packages/` and `examples/`.

The repo's linter configs, `docs/architecture.md`, `docs/conventions.md`, `docs/decisions/`, and the contents of `tools/` were inherited from the Trailhead scaffold. Treat that infrastructure as stable; touch it only when the scaffold itself is wrong for Foundry.

## The one command you need

```bash
pnpm check
```

Runs, in parallel where safe: `tsc --noEmit`, `tsgo` (non-blocking preview), `oxlint`, `ast-grep scan`, `agnix`, `markdownlint-cli2`, and `vitest run --changed HEAD~1`. Exits non-zero on any blocking failure. Target wall time under 10 seconds on a small repo.

Variants:

- `pnpm check:fast` — alias for `pnpm check`. Use during tight inner loops.
- `pnpm check:full` — adds `knip --strict`, `fallow audit`, `tsgolint`, and the full `vitest run` (not just changed). Use before committing.
- `pnpm check:json` — any mode, emits NDJSON diagnostics on stdout. For external harnesses; schema in ADR 0002.
- `pnpm coverage` — vitest with v8 coverage, writes `coverage/` per package.

The check tool lives in `tools/check/`. If a run is slow or noisy, open that file; don't route around it.

## Layout

```text
apps/          deployable programs   (CLI tools, servers, scripts as-a-service)
packages/      publishable libraries  (pure-ish code meant to be imported)
packages/config/  shared tsconfig, vitest presets
tools/         dev-time only          (check runner, scaffolders, ast-grep rules)
tools/ast-grep/rules  project-specific lints (grows over time; see below)
docs/          architecture, conventions, decisions, lessons
.claude/skills Claude Code skills     (add-package, propose-ast-grep-rule, mine-ast-grep-rules, post-friction-lesson, add-visual-linting, add-browser-mcp)
templates/     scaffolds for new packages/apps
```

Internal cross-references use `workspace:*`. Packages resolve each other via exports, not relative paths across workspace boundaries.

## Conventions (the linter enforces these; this section is a pointer, not a rulebook)

- TypeScript strict, ESM only. No CommonJS.
- Functional and procedural. **No `class`, no `this`, no `extends`, no `implements`, no `new` for user-defined types**. If you need grouping, use a module.
- `snake_case` for variables and functions. `PascalCase` for types and type-like exports. `SCREAMING_SNAKE_CASE` for module-level constants.
- One public entry per package: `src/index.ts`. Don't reach into siblings' internals.
- Tests live in `__tests__/` folders colocated next to the sources they cover: `foo.ts` is tested by `__tests__/foo.test.ts` in the same directory.
- Validate external input with Zod at the boundary. Types inside the boundary are inferred from schemas, not declared separately.

### Result discipline (load-bearing)

- Steps and primitives return `Result<T>` (`ok(value)` or `err(StepError)`) from `foundry-core`. **Never throw across a step boundary.** A thrown exception is a bug: the engine catches it and wraps it in `provider_error`, but the step itself should surface failure through `err(...)`.
- Fail with a tagged `StepError` variant (`validation_error`, `provider_error`, `harness_unavailable`, `budget_exceeded`, `schema_violation`, `composite_child_failed`, etc.). Do not leak raw `Error` objects.
- Compose with `map_result` / `flat_map_result`; do not re-throw.

### No secrets

- Never commit API keys, tokens, OAuth artifacts, or `.env` files. `.env*` is gitignored; `.env.example` is the only whitelisted exception.
- Never log secrets. Redact provider errors before surfacing them; never write raw HTTP headers or token material into `StepError.detail`.
- The `harness-claude-code` harness is **OAuth-only via the Claude Code CLI**: it invokes `claude --print` as a subprocess against a host the user has already `claude /login`'d, and Foundry itself never touches tokens or handles refresh. There is no direct HTTP client in the alpha; if you need one, raise it as a separate build, not a patch.

Full list and rationale in `docs/conventions.md`. The ast-grep rules in `tools/ast-grep/rules/` are the source of truth.

## Publishable packages

The alpha publishes four packages from `packages/`:

- `foundry-core` — types, engine, primitives, serialization
- `harness-mock` — deterministic in-process harness
- `harness-claude-code` — Claude Code CLI subprocess harness
- `workflows-standard` — composites (`ensemble`, `adversarial`, `research_cycle`, `refine_loop`, re-exported `with_feedback`)

Each ships `dist/` (compiled via `tsc -p tsconfig.build.json`) plus `README.md` and `LICENSE`. Dev-time `main`/`types`/`exports` point at `src/` so workspace consumers import the `.ts` source directly; `publishConfig` overrides at pack/publish time so npm consumers get the compiled `.js` + `.d.ts`. The packaged-export check under `tools/docs-gates/` packs every publishable package, installs them into a fresh consumer via `file:` specifiers, and imports each one through a plain `node -e` invocation to prove they survive the round trip.

## When you hit friction

If the structure surprises you, if a rule seems wrong, or if you made the same mistake twice, **stop and use the `post-friction-lesson` skill**. The repo learns from friction; drifting around it silently defeats the whole point.

Three adaptation mechanisms, in order of cost:

1. **Lesson** — append to `docs/lessons.md` with date, what confused you, what worked. Cheap. Always do this.
2. **Rule** — if the confusion was a code-pattern issue, use `propose-ast-grep-rule` to add a new YAML rule under `tools/ast-grep/rules/`. Medium. Do this when the same lesson would repeat.
3. **Structure** — if the layout itself was wrong, propose a change to `docs/architecture.md` and the affected paths in one commit. Expensive. Get human review.

Do not silently edit `CLAUDE.md` to patch over confusion. Fix the thing, then update the doc if the fix changes behavior.

## Adding things

- New package: `pnpm scaffold:package <name>` (see `.claude/skills/add-package/SKILL.md`).
- New app: `pnpm scaffold:app <name>`.
- New ast-grep rule: use `.claude/skills/propose-ast-grep-rule/SKILL.md`.

Don't hand-copy from existing packages. The scaffolder keeps the structure uniform; uniformity is what makes this repo cheap for you to navigate.

## What not to do

- Don't add dependencies without checking `pnpm why <pkg>` first — it's often already available workspace-wide.
- Don't write instructions here about code style. That's what the linter is for. This file is for things only context can teach (where stuff lives, what the workflow is, what decisions have already been made).
- Don't add another test runner, bundler, or linter. The stack is fixed: vitest, oxlint, ast-grep, markdownlint-cli2, knip, fallow, agnix, tsc (plus cclint for `.claude/` files via `pnpm lint:claude`). Extend via config, not alternatives.
- Don't skip `pnpm check` before committing. The check command is the feedback loop; bypassing it breaks the contract.

## Pointers

- `docs/architecture.md` — why things are where they are
- `docs/conventions.md` — full convention list with examples
- `docs/decisions/` — ADRs (append-only, numbered)
- `docs/lessons.md` — friction log (append-only)
- `docs/task-protocol.md` — the `.foundry/task/<id>/` artifact contract external harnesses read/write
- `.ridgeline/builds/` — build briefs for ridgeline (spec, shape, design, constraints, taste)
- `tools/check/README.md` — how the check pipeline works and how to extend it
- `.markdownlint-cli2.jsonc` — shared Markdown lint config (part of `pnpm check`)
- `.mcp.json` — project-level MCP servers. Registers the `ast-grep` MCP used by `propose-ast-grep-rule`
- `AGENTS.md` — portability pointer for tools that read `AGENTS.md` instead of `CLAUDE.md`
- `pnpm lint:claude` — validates `CLAUDE.md`, `AGENTS.md`, and `.claude/` project files (not in `pnpm check`; run on demand)
