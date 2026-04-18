# Phase 3: Composites, Examples, Documentation, and Release Gates

## Goal

Close the alpha by shipping the patterns real workflow authors reach for, the
remaining executable examples that prove the framework end-to-end, the repo-wide
documentation surface, and the mechanical gates that lift Foundry from "runs on
my machine" to spec-§11-complete. When this phase lands, a newcomer can read the
root README, pick an example, run a single `pnpm` command, and watch the factory
metaphor play out in CLI output that respects the design brief's color tokens
and status sigils. A fresh clone installs, typechecks, lints, tests, builds,
produces packable tarballs that import cleanly from a fresh `node_modules/`, and
every numbered success criterion in spec §11 has a passing automated check.

The composite library in `@foundry/workflows-standard` turns the primitive set
into the patterns authors actually need: `ensemble` (fan-out-then-synthesize
with both structured-JSON and free-form synthesis modes), `adversarial` (worker
paired with evaluator, retrying on fail with feedback), `research_cycle`
(gap-driven iterative research where findings accumulate across iterations
rather than being overwritten), `refine_loop` (iterate until convergence), and
a re-export of `with_feedback` for completeness. Each composite is
harness-agnostic — it composes primitives and does not import from any harness
package — and each ships with unit tests against the mock, a round-trip test
extending the contract test from Phase 1, and a README section with a working
code example that runs in CI.

Two more examples land alongside `single-agent`: `ensemble-synth` (three
specialists plus a synthesizer) and `adversarial-writer` (worker drafts,
evaluator critiques, worker revises). Each has its own `package.json`, a README
with a runnable one-liner, and CI coverage under `examples/__tests__/` against
the mock harness. The root README describes the four layers, names
compositional recursion as the organizing principle, and follows the design
brief's voice — opinionated, factory-metaphor, no marketing prose.

The release gates close the last acceptance criteria: `docs/contracts/` holds
one markdown file per load-bearing contract (`provider.md`, `harness.md`,
`step.md`, `serialization.md`, `shadow-eval.md`); a doc-sync test fails if any
exported symbol in any package lacks a JSDoc block; a link-check test fails on
any broken internal markdown link; an executable-examples test extracts every
`ts` or `sh` fence from READMEs and `docs/contracts/` and either runs it or
confirms an explicit `ignore` marker; vitest v8 coverage enforces 80% for
`foundry-core` and `workflows-standard` and 70% for each harness; a GitHub
Actions workflow on `main` and on every PR runs install, typecheck, lint,
tests, build, packaged-export check, executable-examples check, and coverage
gates, blocking merge on any failure; and the spec's Check Command exits 0
from a fresh clone.

## Context

Phase 1 produced the load-bearing core (types, eleven primitives, engine,
describe/hydrate round-trip), the mock harness as a first-class citizen, and
the `single-agent` example running end-to-end against the mock. Phase 2 added
the real Claude Code harness (subprocess lifecycle, stream parsing, tool-call
loop, capability forwarding, error-signature handling, budget enforcement)
with a live-gated integration test and a stubbed suite that runs
unconditionally in CI.

The `@foundry/workflows-standard` package shell was scaffolded in Phase 1 with
a re-export of `with_feedback` from core; its four substantive composites are
implemented in this phase. Two of the three example directories do not yet
exist; this phase creates them. The root README exists as a minimal pointer
from Phase 1; this phase rewrites it into the spec-required shape. No GitHub
Actions workflow exists yet; this phase adds it.

The project's existing `pnpm check` pipeline has been the mechanical gate
across Phases 1 and 2. This phase adds the repo-wide validation the spec
requires on top of it — doc-sync, link-check, executable-examples, coverage
thresholds, packaged-export — and wires all of them into a CI workflow so
merges to `main` cannot regress any of the spec's twelve success criteria.
Where the project's existing `pnpm check` already covers a concern (oxlint,
ast-grep, markdownlint, knip, fallow, agnix), this phase defers to it rather
than introducing a second toolchain.

## Acceptance Criteria

1. `@foundry/workflows-standard` exports `ensemble`, `adversarial`,
   `research_cycle`, `refine_loop`, and re-exports `with_feedback` from
   `src/index.ts`. Each carries a JSDoc block with purpose, parameters,
   return, and at least one `@example` fenced code block.
2. `ensemble(specialists, synthesizer)` supports both structured-JSON and
   free-form synthesis modes; each mode has a unit test against the mock
   harness. The structured-JSON test asserts the synthesizer sees
   validated proposals.
3. `adversarial(worker, evaluator, options)` has unit tests for the
   happy path (`verdict: 'pass'` returns worker output), the retry path
   (`verdict: 'fail'` with feedback re-runs worker with the feedback
   string visible in its input), and max-retries termination producing a
   typed `StepError`.
4. `research_cycle(gap_analyzer, specialists, synthesizer,
   max_iterations)` has a unit test proving findings accumulate across
   iterations rather than being overwritten, a test for termination when
   the gap analyzer reports no gaps (with the termination reason visible
   on emitted events), and a test for termination at `max_iterations`
   producing a typed error.
5. `refine_loop(initial, refiner, converged, max_iterations)` has unit
   tests covering convergence (stopping when `converged(output)` returns
   true), iteration (each iteration sees the prior output as input), and
   max-iterations termination.
6. A composite-of-composites integration test wraps an `ensemble` inside
   an `adversarial`, runs end-to-end against the mock harness, proves
   the evaluator sees the ensemble's synthesized output, and proves a
   failed verdict triggers a full ensemble re-run. Event ordering is
   asserted.
7. Every composite has a round-trip test (`construct → describe →
   hydrate → describe → deep-equal`), and the contract test from Phase 1
   is extended to iterate over these composites as well.
8. `@foundry/workflows-standard`'s runtime dependency list in
   `package.json` is `foundry-core` only; a dependency-direction test
   asserts it imports from no harness package.
9. Each composite's README section contains a code example that is
   extracted and executed by the executable-examples test runner.
10. `examples/ensemble-synth/` and `examples/adversarial-writer/` each
    exist with their own `package.json` depending on workspace
    packages, a README following the design brief's skeleton, and a
    runnable `pnpm --filter <name> start` command. Both examples'
    source code is exercised by tests under `examples/__tests__/` that
    run against the mock harness and pass in CI.
11. The root `README.md` describes the four layers (harnesses → core →
    workflow library → examples), names compositional recursion as the
    organizing principle, states the alpha scope, and links to every
    example with the one-liner that runs it. The prose follows the
    design brief's voice — opinionated, factory-metaphor, no marketing
    prose ("comprehensive", "robust", "seamless", "leverages"), no
    "coming soon" stubs. Headings respect the design brief's typographic
    discipline.
12. CLI output produced by all three examples uses the design brief's
    color tokens and status sigils: `●` alert orange `#ff6b1a` for
    running, `○` deep teal `#0b6e7f` for idle, `✓` cool green `#2ecc71`
    for success, `✗` hot red `#e63946` for failure, `▲` acid yellow
    `#ffd60a` for warning. A snapshot test over string-shaped CLI
    output verifies the sigil-and-color sequence for each example.
13. `docs/contracts/` contains `provider.md`, `harness.md`, `step.md`,
    `serialization.md`, and `shadow-eval.md`. Each documents the stable
    contract in prose and contains at least one executed code example.
14. A doc-sync test fails if any symbol exported from any package's
    `src/index.ts` lacks a JSDoc block with purpose, parameters,
    return, and at least one `@example` fence. This includes core,
    both harnesses, and workflows-standard.
15. A link-check test fails if any markdown file in the repo contains
    a broken internal link.
16. An executable-examples test extracts every fenced code block tagged
    `ts` or `sh` from `README.md`, every `packages/*/README.md`, every
    `examples/*/README.md`, and every `docs/contracts/*.md`, and either
    runs it successfully or confirms it is explicitly marked `ignore`.
17. Vitest v8 coverage is configured per package with thresholds:
    `foundry-core` ≥80%, `@foundry/workflows-standard` ≥80%,
    `@foundry/harness-mock` ≥70%, `@foundry/harness-claude-code` ≥70%.
    `pnpm coverage` writes `coverage/` per package. Coverage
    regressions fail CI.
18. `LICENSE` (MIT) exists at the repo root; every package
    `package.json` declares `"license": "MIT"` and the per-package
    `README` points at the root file. `CHANGELOG.md` and
    `.changeset/config.json` exist at the repo root, configured for
    the four publishable packages. `.gitignore` excludes `node_modules`,
    `dist`, `coverage`, `.DS_Store`, `*.log`, and `.env*` (with
    `.env.example` whitelisted). Each package ships an `.npmignore`
    excluding source maps and tests from the published tarball while
    including `dist/` and `README.md`.
19. `pnpm pack` produces a tarball for every publishable package; a
    packaged-export check unpacks each tarball into a fresh
    `node_modules/`, imports the package's public entry, and exits 0.
    The check runs in CI and blocks merges.
20. A GitHub Actions workflow runs on pushes and pull requests to
    `main` and fails the job if any of the following fails: install
    (`pnpm install --frozen-lockfile`), typecheck (`pnpm -r
    typecheck`), lint (`pnpm -r lint`), tests (`pnpm -r test --run`),
    build (`pnpm -r build`), packaged-export check,
    executable-examples check, doc-sync check, link-check, or
    coverage thresholds. `main` is protected so merges require a
    green build.
21. `CLAUDE.md` and `AGENTS.md` at the repo root document the
    agent-facing conventions (snake_case, no classes, Result
    discipline, no secrets, claude-code harness is OAuth-only via the
    CLI) in the form spec §10 requires, without contradicting earlier
    sections.
22. The spec's Check Command (`pnpm install --frozen-lockfile &&
    pnpm -r typecheck && pnpm -r lint && pnpm -r test --run &&
    pnpm -r build && pnpm -r pack --pack-destination
    /tmp/foundry-pack-check`) exits 0 from a fresh clone.
23. Every numbered success criterion in spec §11 (items 1–12) has a
    passing automated check. The phase handoff lists each criterion
    paired with the test or CI step that verifies it.
24. The project's existing `pnpm check` pipeline and `pnpm check:full`
    both exit 0 on the final state of the repo.

## Spec Reference

- §8 — the composite library in full: `ensemble` (both synthesis modes),
  `adversarial`, `research_cycle` (with accumulating findings),
  `refine_loop`, and re-exported `with_feedback`. Each with unit tests,
  round-trip test, executable README example, and harness-agnostic
  dependency posture.
- §9 — all three example workflows (`single-agent` already landed in
  Phase 1; `ensemble-synth` and `adversarial-writer` land here) as
  package-directory examples with runnable one-liners and CI coverage.
- §10 — documentation in full: JSDoc on every exported symbol, per-
  package README skeleton, executable examples, `docs/contracts/` with
  one file per load-bearing contract, root README framing the four
  layers.
- §11 — every numbered success criterion satisfied: fresh-clone build,
  packable tarballs, per-primitive and per-composite round-trip, <5ms
  engine overhead, network-silent mock suite, stubbed-subprocess
  claude-code suite plus live-gated integration, composite integration
  tests, example tests in CI, doc-sync and link-check and executable-
  examples, coverage thresholds, and the variant caps plus no-class
  lint holding across the tree.
- §12 — non-goals verified by absence: no `harness-claude-api`, no
  ollama harness, no sandboxing, no OAuth management, no ridgeline
  port, no mindustry UI, no extra MCP servers, no eval suite, no meta
  workflows, no workflow registry, no cross-harness delegation, no
  Python scripting, no distributed execution, no telemetry.
