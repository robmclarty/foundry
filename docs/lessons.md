# Lessons

Append-only log of friction points encountered while working in this repo. See `.claude/skills/post-friction-lesson/SKILL.md` for when and how to add entries.

New entries go at the top under today's date heading. Old entries are never edited or deleted — if the lesson becomes obsolete, add a new entry noting that, and link back.

---

## Format

```markdown
## YYYY-MM-DD

### Lesson: <short title>

**What happened:** <one or two sentences>

**What fixed it:** <what resolved the confusion>

**Potential next step:**
- [ ] rule: <propose an ast-grep rule>
- [ ] doc: <update conventions.md or architecture.md>
- [ ] structure: <open an ADR>
- [x] no action needed

**Related:** <PR, commit, rule id, or "none">
```

---

<!-- entries go below this line -->

## 2026-04-18

### Lesson: ensemble synthesizers leak prose into the output channel

**What happened:** `example-bug-fix-benchmark` with `FOUNDRY_HARNESS=claude-code` ran 5 fixtures × 3 configs against `claude-haiku-4-5-20251001`. Every config passed every fixture *except* `ensemble-3 → swapped_args`. All three specialists and the synthesizer produced the exact same correct line of code — but the synthesizer prefixed it with a prose preamble ("All three candidates are functionally identical and pass the tests. Candidate 3 is best—it's clean and follows CLAUDE.md guidance..."), then a fenced code block. `oracle.ts::strip_code_fences` uses `/^```(?:\w+)?\n([\s\S]*?)\n```\s*$/` which is anchored to start-of-string, so the preamble prevented the fence from being stripped, `node --test` tried to parse the prose as JS, and the cell failed.

Two distinct defects surface together:

1. **Prompt discipline.** `SYSTEM_PROMPT` says "Output ONLY the entire fixed source file... Do not include commentary, markdown, or code fences." The single-agent and specialists obeyed. The synthesizer — same system prompt, different task framing ("Pick or merge them into one that passes the test") — treated the request as a code-review question and narrated its reasoning. The moment a prompt asks a model to *compare and choose*, the "output only code" constraint starts losing.
2. **Brittle extraction.** Even when the model does leak commentary, an anchored fence-strip regex is the wrong tool. A realistic extractor should find the *last* code block in the response, or recover gracefully from surrounding prose. Strict anchoring trades robustness for simplicity and loses on the first model that decides to "explain its choice."

**What fixed it:** Nothing yet — diagnosis only. Candidate responses: (a) harden `build_synth_text` with an explicit "no preamble, no trailing commentary, fenced output OK" instruction and a format exemplar; (b) relax `strip_code_fences` to pick the longest/last fenced block and fall back to raw; (c) add a deterministic post-synthesis `extract_source` script step so prompt drift can't break the pipeline. (c) is the most Foundry-shaped answer — making structural guarantees a property of the *composition*, not the agent.

**Potential next step:**

- [ ] structure: add an `extract_code_block` primitive (or a helper in `workflows-standard`) that every agent-producing-code path can wrap its agent in. Synthesizers are the obvious first customer but the same brittleness applies anywhere a model is asked to emit structured text.
- [ ] doc: capture in `docs/conventions.md` the rule "never parse agent output with anchored regexes; always use a recovery-tolerant extractor at the composition boundary."
- [ ] rule: ast-grep rule flagging `^...$`-anchored fence regexes in example/harness code.

**Related:** `examples/bug-fix-benchmark/src/oracle.ts:24` (the anchored regex), `examples/bug-fix-benchmark/src/prompts.ts:33` (the synthesizer prompt), benchmark run 2026-04-18 (single-agent 5/5 · ensemble-3 4/5 · refine-loop-3 5/5).

### Lesson: easy fixtures don't measure loop configurations

**What happened:** Same benchmark run. `refine-loop-3` had `max_iterations=3` but every fixture converged on iteration 0 — the first proposal passed the oracle, so the refiner never ran. The loop degenerated to "single-agent + wrapper overhead" (~3s extra per fixture for no quality gain) and the `avg_iter=1.0` column in the summary carried no signal. Ensemble-3 exposed a similar degeneracy: all three specialists produced identical code on most fixtures, so the synthesizer's "pick or merge" had nothing to pick between. The five seeded bugs (`off_by_one`, `wrong_comparison`, `swapped_args`, `missing_null_guard`, `reduce_accumulator`) are textbook one-liner fixes that a current-gen Haiku nails zero-shot. The benchmark proves the wiring works; it does not measure the articulation patterns it was built to compare.

**What fixed it:** Still open. The concrete next step is to seed fixtures that *actually* stress the loop: multi-failure-mode bugs where one edge case passes and one doesn't (partial credit first pass), bugs whose diagnosis requires reading the test stdout (refine_loop's advantage), and bugs with multiple plausible approaches (ensemble's advantage). Until the fixture set is upgraded, the benchmark's comparative numbers should be read as "smoke-test pass" not "pattern A beats pattern B."

**Potential next step:**

- [ ] structure: upgrade `examples/bug-fix-benchmark/fixtures/` to a tiered set (trivial / moderate / hard) and surface the tier in the summary table; see the plan in this conversation's follow-up.
- [ ] doc: add a "when to add a benchmark fixture" section to the README explaining that a fixture earns its place only if it differentiates at least two configs.
- [x] no action needed on the harness/engine — this is purely a fixture-design issue.

**Related:** `examples/bug-fix-benchmark/fixtures/`, benchmark run 2026-04-18 (refine-loop-3 converged on iter 0 for all 5 fixtures).

### Lesson: `claude --print --output-format stream-json` requires `--verbose`

**What happened:** The first live run of `harness-claude-code` (via `example-single-agent` with `FOUNDRY_HARNESS=claude-code`) surfaced a `provider_error` with no detail in the engine event stream. Reproducing the CLI invocation by hand showed the real cause: `Error: When using --print, --output-format=stream-json requires --verbose`. The harness was building an argv that the CLI rejects synchronously, so no stream bytes were ever written and the step error carried no usable message.

**What fixed it:** Added `--verbose` to the base argv in `build_claude_invocation` (`packages/harness-claude-code/src/capabilities.ts`) and pinned it with an assertion in `capabilities.test.ts`. The fixture tests in `harness-claude-code` all simulate stdout with a fake `SpawnFn`, so this CLI-contract constraint can't be caught by the unit layer — it's a live-CLI-only failure mode.

**Potential next step:**

- [ ] doc: note in `packages/harness-claude-code/README.md` that the live integration test (`FOUNDRY_TEST_CLAUDE_LIVE=1`) is the only gate that catches CLI-contract drift; consider enabling it in CI on a schedule
- [x] no action needed for the harness itself — regression test pins the flag

**Related:** `packages/harness-claude-code/src/capabilities.ts`, `packages/harness-claude-code/src/__tests__/capabilities.test.ts`

### Lesson: oxlint-tsgolint ≥ 0.17.0 panics on our tree

**What happened:** After the root `tsconfig.json` was fixed to actually include the workspace, `pnpm check:full` started running tsgolint for real — which turned out to panic mid-output (`Bad UTF-16 character offset. Line: 97, character: 75.` from `cmd/tsgolint/main.go:255`). The panic fires while `printDiagnostic` tries to locate a diagnostic's source range, and it's inside a per-diagnostic goroutine, so when one crashes the process exits and every finding that was still buffered is dropped. At 0.21.1 the run showed ~186 findings before the panic; at 0.16.0 the same tree reports 325.

**What fixed it:** Pinned `oxlint-tsgolint` to `0.16.0` in the root `package.json`. Bisected versions 0.15.0 → 0.21.1; panic was introduced in 0.17.0 and still present at 0.21.1. Holding at 0.16.0 until upstream fixes the range computation — track via <https://github.com/oxc-project/tsgolint/issues>.

**Potential next step:**

- [ ] doc: revisit the pin after the next oxlint-tsgolint minor release; unpin when a clean run reproduces
- [x] no action needed (beyond the pin)

**Related:** none (no upstream issue filed yet; if this recurs, file one with the full trace and a minimal repro from `packages/harness-claude-code/src/subprocess.ts`).
