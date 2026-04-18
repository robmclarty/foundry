# Foundry

The articulation layer for composable agentic workflows. A TypeScript framework whose organizing principle is **compositional recursion**: a workflow is a step, and any step position can hold a workflow. Agent calls and deterministic scripts compose as equal citizens.

Foundry is the spine. Later builds (ridgeline v2, the mindustry authoring UI, the workflow library, the verify/memory MCPs, the evaluation suite) tie into it; if the alpha contracts are right, every later build is additive.

## Status

Pre-alpha. The alpha build is specified in full under `.ridgeline/builds/alpha/` and produced by an overnight ridgeline run.

## The four layers

```text
workflow library  (ensemble, adversarial, research_cycle, refine_loop)
         ↓ depends on
  foundry core   (primitives, engine, context, serialization, types)
         ↑ depends on                       ↑ depends on
  harnesses    (mock, claude-code)     examples, future workflows
```

One direction of dependency. Core has zero imports from any harness; harnesses import from core. Composites are harness-agnostic.

## Alpha packages (scaffolded by the build)

- `packages/foundry-core` — load-bearing types (`Result`, `Step`, `Context`, `Provider`, `Harness`, `Tool`, `Agent`, `Schema`, `StepError`), the `run(step, input, ctx)` engine, the composition primitives, and the `describe`/`hydrate` serialization contract.
- `packages/harness-mock` — canned-response harness. First-class citizen, shipped alongside the real harness, used by foundry's own tests and by workflow authors' unit tests.
- `packages/harness-claude-code` — wraps the `claude --print` subprocess from the Claude Code CLI, OAuth-authenticated on the host. The alpha's reference `Harness` implementation.
- `packages/workflows-standard` — `ensemble`, `adversarial`, `research_cycle`, `refine_loop`, `with_feedback`.
- `examples/` — `single-agent/`, `ensemble-synth/`, `adversarial-writer/`. Each runs as a test against the mock harness and as a script against the real one.

## Get started

```bash
pnpm install
pnpm check   # typecheck, lint, structural lints, dead-code scan, tests
```

`pnpm check` is the single feedback loop; variants `check:fast`, `check:full`, `check:json` in `tools/check/README.md`. The alpha spec's own gate is:

```bash
pnpm install --frozen-lockfile && pnpm -r typecheck && pnpm -r lint && pnpm -r test --run && pnpm -r build && pnpm -r pack --pack-destination /tmp/foundry-pack-check
```

## Layout

```text
apps/                   (reserved; currently unused in alpha)
packages/               library packages (foundry-core, harness-*, workflows-standard)
packages/config/        shared tsconfig, vitest presets
examples/               executable example workflows
tools/                  dev-time scripts (check runner, scaffolders, ast-grep rules)
docs/                   architecture, conventions, decisions, lessons
.ridgeline/builds/      build briefs for ridgeline (spec, shape, design, constraints, taste)
.claude/                Claude Code skills
templates/              scaffolds for new packages/apps
```

## Project docs (outside this repo)

The long-form Foundry design lives alongside the code, not inside it:

- `../docs/architecture.md` — how the system works, how it is used, how users extend it
- `../docs/usage.example.md` — idiomatic syntax for workflows, blocks, and steps
- `../docs/vision.md` — why foundry exists
- `../docs/harness-engineering-for-foundry.md` and `…-foundry2.md` — harness design notes

## In-repo pointers

- `CLAUDE.md` / `AGENTS.md` — operational guidance for agents working in this repo
- `docs/architecture.md` — repo-level architecture (inherited scaffold doc)
- `docs/conventions.md` — code style and structural rules
- `docs/decisions/` — ADRs (append-only)
- `docs/task-protocol.md` — external-harness artifact contract
- `.ridgeline/builds/alpha/` — the alpha brief ridgeline builds from

## License

MIT. See LICENSE.
