# Changelog

All notable changes to Foundry are documented here. Version bumps follow the changeset discipline described in the alpha constraints. The four publishable packages (`foundry-core`, `harness-mock`, `harness-claude-code`, `workflows-standard`) are linked and move together.

## Unreleased

- Phase 3 composites: ship `ensemble`, `adversarial`, `research_cycle`, and `refine_loop` in `workflows-standard`; re-export `with_feedback` from `foundry-core` for symmetry.
- Add `examples/ensemble-synth` and `examples/adversarial-writer` runnable examples against the mock harness.
- Ship `docs/contracts/{provider,harness,step,serialization,shadow-eval}.md`.
- Add release gates: doc-sync (`@example` on public exports), internal-link check, executable-examples (first code fence per package README), coverage thresholds (80 statements / 80 lines / 80 functions / 70 branches per publishable package), and the packaged-export smoke test (pack → file:-install → `node -e "import()"`).
- Wire publishability: per-package `tsconfig.build.json`, `publishConfig` overrides, `files` allowlist, `.npmignore`, linked changeset config.
- Derive repo from the Trailhead scaffold; set project identity to Foundry.
