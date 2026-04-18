# Changelog

All notable changes to Foundry are documented here. Version bumps follow the changeset discipline described in the alpha constraints. The four publishable packages (`foundry-core`, `harness-mock`, `harness-claude-code`, `workflows-standard`) are linked and move together.

## v0.0.2 — initial release — 2026-04-18

First tagged release. Foundry is a pre-alpha pnpm workspace for the articulation-layer framework (compositional recursion for agentic workflows), derived from the Trailhead scaffold and rebranded.

The alpha bundle ships four publishable packages — `foundry-core`, `harness-mock`, `harness-claude-code`, `workflows-standard` — plus runnable examples (`ensemble-synth`, `adversarial-writer`) that execute against the mock harness.

Highlights:

- **Core**: engine, primitives, `Result<T>`/`StepError` discipline (no throws across step boundaries), describe/hydrate serialization.
- **Composites**: `ensemble`, `adversarial`, `research_cycle`, `refine_loop`; `with_feedback` re-exported from core.
- **Harnesses**: deterministic in-process mock; Claude Code CLI subprocess (OAuth-only — Foundry never touches tokens).
- **`pnpm check` pipeline**: tsc (focused + catchall), tsgo (non-blocking), oxlint, ast-grep with paired snapshot tests, agnix, markdownlint, vitest, knip, fallow, tsgolint. Fast (<10s) and full (<60s) modes with NDJSON output for external harnesses.
- **Release gates**: doc-sync (`@example` on public exports), internal-link check, executable-examples (first fence per package README), per-package coverage thresholds (80/80/80/70), packaged-export smoke test (pack → file:-install → `node -e "import()"`).
- **Publishability**: per-package `tsconfig.build.json`, `publishConfig` source/dist swap, `files` allowlist, linked changeset config.
- **Docs**: `docs/architecture.md`, `docs/conventions.md`, numbered ADRs, and `docs/contracts/{provider,harness,step,serialization,shadow-eval}.md`.
