# Foundry

The articulation layer for agentic workflows. A TypeScript framework whose organizing principle is **compositional recursion**: a workflow is a step, and any step position can hold a workflow. Agent calls and deterministic scripts compose as equal citizens on the factory floor.

Foundry is the spine. Later builds — ridgeline v2, the mindustry authoring UI, the workflow library, the verify/memory MCPs, the evaluation suite — tie into it. If the alpha contracts are right, every later build is additive.

## The four layers

```text
examples                (single-agent, ensemble-synth, adversarial-writer)
      ↑ build on
workflow library        (ensemble, adversarial, research_cycle, refine_loop)
      ↑ composes
foundry-core            (primitives, engine, context, serialization, types)
      ↑ drives
harnesses               (mock, claude-code)
```

Dependency flows in one direction. `foundry-core` has zero imports from any harness package. Harnesses depend on core. The workflow library depends on core alone — harness-agnostic. Examples pin a harness per package. Break the direction, break the build.

## Alpha packages

- `packages/foundry-core` — load-bearing types (`Result`, `Step`, `Context`, `Provider`, `Harness`, `Tool`, `Agent`, `Schema`, `StepError`), the `run(step, input, ctx)` engine, the eleven composition primitives, and the `describe`/`hydrate` serialization contract.
- `packages/harness-mock` — canned-response harness. First-class citizen, shipped alongside the real harness, used by foundry's own tests and by workflow authors' unit tests. Network-silent.
- `packages/harness-claude-code` — wraps the `claude --print` subprocess from the Claude Code CLI, OAuth-authenticated on the host. The alpha's reference `Harness` implementation.
- `packages/workflows-standard` — `ensemble` (structured or free-form synthesis), `adversarial` (worker + evaluator + retry-with-feedback), `research_cycle` (accumulating findings across iterations), `refine_loop` (iterate to convergence), `with_feedback`.
- `examples/` — three runnable demos; each exercised by a test against the mock harness in CI.

## Examples

Every example emits NDJSON engine events plus design-brief-styled status lines (`●` running, `✓` success, `✗` failure) and takes its demo input as a positional argument.

- **`examples/single-agent`** — `script → agent → script`. The minimum viable workflow.

  ```sh
  pnpm --filter example-single-agent start
  ```

- **`examples/ensemble-synth`** — three reviewer agents critique a draft in parallel, a synthesizer merges their feedback.

  ```sh
  pnpm --filter example-ensemble-synth start
  ```

- **`examples/adversarial-writer`** — writer drafts, judge critiques, failed verdict threads feedback back into the writer until it passes.

  ```sh
  pnpm --filter example-adversarial-writer start
  ```

## Install and check

```sh
pnpm install
pnpm check
```

`pnpm check` is the single feedback loop — typecheck, oxlint, ast-grep, markdownlint, knip, fallow, agnix, vitest — under 10 seconds on a clean tree. Variants (`check:fast`, `check:full`, `check:json`) are documented in `tools/check/README.md`.

The alpha's release gate is stricter:

```sh
pnpm install --frozen-lockfile && \
  pnpm -r typecheck && pnpm -r lint && \
  pnpm -r test --run && pnpm -r build && \
  pnpm -r pack --pack-destination /tmp/foundry-pack-check
```

## Contracts

Load-bearing contracts are documented under `docs/contracts/`:

- [`provider.md`](docs/contracts/provider.md) — what `Provider` is and is not
- [`harness.md`](docs/contracts/harness.md) — the `Harness.execute` boundary
- [`step.md`](docs/contracts/step.md) — `run` / `describe` / `hydrate`
- [`serialization.md`](docs/contracts/serialization.md) — `StepDescriptor` and round-trip
- [`shadow-eval.md`](docs/contracts/shadow-eval.md) — A/B candidate evaluation

## Layout

```text
apps/                   (reserved; currently unused in alpha)
packages/               library packages (foundry-core, harness-*, workflows-standard)
packages/config/        shared tsconfig, vitest presets
examples/               runnable example workflows; __tests__ exercises them
tools/                  dev-time scripts (check runner, scaffolders, ast-grep rules)
docs/                   architecture, conventions, decisions, contracts, lessons
.ridgeline/builds/      build briefs for ridgeline (spec, shape, design, constraints, taste)
.claude/                Claude Code skills
templates/              scaffolds for new packages/apps
```

## Agent-facing pointers

- [`CLAUDE.md`](CLAUDE.md) / [`AGENTS.md`](AGENTS.md) — operational guidance for agents working in this repo
- [`docs/architecture.md`](docs/architecture.md) — repo-level architecture
- [`docs/conventions.md`](docs/conventions.md) — code style and structural rules (snake_case, no classes, Result discipline)
- [`docs/decisions/`](docs/decisions) — ADRs, append-only
- [`docs/task-protocol.md`](docs/task-protocol.md) — external-harness artifact contract
- [`.ridgeline/builds/alpha/`](.ridgeline/builds/alpha) — the alpha spec, shape, design, constraints, and taste briefs

## Status

Pre-alpha. Four packages (`foundry-core`, `harness-mock`, `harness-claude-code`, `workflows-standard`) and three examples. Node 22+, TypeScript 5.9+, ESM only.

## License

MIT. See [LICENSE](LICENSE).
