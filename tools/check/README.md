# tools/check

The single feedback loop for this repo. `pnpm check` runs it; everything else is an implementation detail.

## Modes

| Command              | Runs                                                                           | Target time |
|----------------------|--------------------------------------------------------------------------------|-------------|
| `pnpm check`         | tsc, tsc (catchall), tsgo (non-blocking), oxlint, ast-grep, agnix, markdownlint, vitest changed | < 10s       |
| `pnpm check:fast`    | alias for `check`                                                               | < 10s       |
| `pnpm check:full`    | all of the above + knip --strict, fallow, tsgolint, all vitest tests            | < 60s       |
| `pnpm check:json`    | any mode, but emits NDJSON diagnostics on stdout                                | same        |

The fast mode is for the tight inner loop (run after every change Claude makes). The full mode is for pre-commit and CI. The JSON mode is for external harnesses that prefer to parse results instead of scraping terminal output — see ADR 0002 for the schema.

## How it works

All tasks are spawned as independent subprocesses and `Promise.all`'d. They share no state. Failure is local — a failing typecheck doesn't prevent the linters from reporting their own findings, so you see the full picture in one shot instead of playing whack-a-mole.

The `typecheck-all` task runs a second `tsc --noEmit` against `tsconfig.catchall.json`, which widens `include` to `**/*.{ts,mts,cts}` across the whole repo. It exists to catch files that drift out of the focused root `tsconfig.json` `include` — for example, a template file or a loose config that Zed's per-file LSP sees but the primary typecheck ignores. Treat it as the "did we miss something" gate; fix errors it surfaces rather than adding them to its excludes.

Output rules (designed for LLM-friendly terminals):

- **Quiet on success.** A task that passes prints one line: `✓ name  duration`. No noise.
- **Verbose on failure.** A failing task dumps its full output under a divider so the LLM can read the actual error.
- **Always-show exceptions.** Vitest prints its summary even on success (test counts matter). This is per-task via `quiet_on_success: false`.
- **Structured diagnostics.** Every analyzer's output is reshaped into a single normal form (rule / violation / fix / docs). See `docs/decisions/0002-check-error-format.md` for the schema and the rationale.
- **Non-blocking tasks.** Preview analyzers (`tsgo` today) can be wired as non-blocking — their output is shown, their diagnostics stream through the same pipeline, but they do not flip the exit code. See `docs/decisions/0003-tsgo-parallel-path.md`.

## Extending it

To add a task, edit `tools/check/check.ts` and append to `TASKS`. Rules:

1. The task must be **deterministic and idempotent**. No network calls, no mutation.
2. It must accept a `--format` or `--reporter` flag that produces machine-readable output (unix, compact, dot, or JSON). If it only does pretty-print, it doesn't belong here — put it in a separate script.
3. Set `quiet_on_success: true` unless the task's success output is genuinely informative.
4. Pick `required_in` carefully. Slow tasks (> 2s on a warm cache) should only be in `full`.
5. Add a parser to `tools/check/parsers.ts` under the same task name so the task's output joins the structured diagnostic stream. If the analyzer exposes only pretty-printed output, a parser is optional — the task falls back to raw output on failure.
6. If the analyzer has repo-specific rules, register one-line fix exemplars in `tools/check/fixes.ts`.
7. Use `non_blocking: true` for preview/experimental analyzers you want to measure but not gate on (ADR 0003). The runner separates soft failures from hard failures; only the latter flip the exit code.

Do not add formatters (prettier, biome format). Formatting should happen on save via your editor, not during `check`. Adding it here slows the loop for no signal.

## Exit codes

- `0` — everything passed.
- `1` — at least one task failed.
- `-1` — a task couldn't spawn (bad binary, missing dep). Treated as a failure.

## When a check is "wrong"

If `pnpm check` fails but you believe the code is fine:

1. First, read the actual output. Don't assume the checker is wrong.
2. If the check is genuinely incorrect (false positive in an ast-grep rule, knip miss, etc.), fix the rule or its configuration. Do **not** add ignore comments as a first resort — that's how a codebase accumulates silent rot.
3. If you must suppress, do it at the narrowest scope possible and add a one-line comment explaining why.
