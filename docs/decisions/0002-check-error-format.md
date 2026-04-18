# 0002. Check pipeline diagnostic format

- **Status:** accepted
- **Date:** 2026-04-17
- **Deciders:** repo author
- **Supersedes:** part of ADR 0001 (the "what `pnpm check` prints" half)

## Context

`pnpm check` runs a fan-out of eight independent analyzers. Each analyzer has
its own output convention: tsc prints `file(line,col): error TS####: message`,
oxlint has a dozen formats, ast-grep paints ASCII boxes, markdownlint emits
`file:line MDxxx/name message`, knip and fallow each ship a custom JSON. When a
check fails, an LLM reading the terminal has to mentally unify these formats
before it can diagnose anything. That unification tax is exactly the feedback
loop cost this repo exists to minimize.

The status quo (Plan A's starting point) mitigated this with "quiet on success,
verbose on failure" but left each tool's raw format in place on failure. The
LLM still had to parse each dialect.

## Decision

Every analyzer diagnostic is reshaped into a single normal form before it
reaches the terminal or an external harness. The normal form has four
load-bearing fields the LLM reads:

1. **rule** — a stable identifier (e.g. `TS2322`, `no-class-declaration`,
   `MD022`, `unused-export`).
2. **violation** — the analyzer's message, verbatim.
3. **fix** — a one-line exemplar of the correct shape. Repo-specific rules
   link to their concrete alternative (e.g. "use a factory function plus a
   record type"); third-party rules fall back to the analyzer's own help text
   or URL.
4. **docs** — a link to the canonical explanation: a section of
   `docs/conventions.md` for repo rules, an external rule page otherwise.

The full diagnostic schema is:

```jsonc
{
  "tool": "ast-grep",              // which analyzer produced it
  "rule": "no-class-declaration",  // stable id within that analyzer, or null
  "file": "src/foo.ts",            // repo-relative path, or null
  "line": 12,                      // 1-indexed, or null
  "col": 4,                        // 1-indexed, or null
  "severity": "error",             // "error" | "warning" | "info"
  "message": "Use functions...",   // violation text
  "fix": "use a factory function plus a record type; see the Counter example",
  "docs": "docs/conventions.md#functional-and-procedural-no-classes"
}
```

Consumers:

- **Pretty mode** (default `pnpm check`): each failing task's diagnostics are
  rendered one block per diagnostic — `severity tool rule loc` header,
  `violation: …`, optional `fix: …`, optional `docs: …`. Quiet on success is
  preserved.
- **JSON mode** (`pnpm check:json`): emits one diagnostic per line as NDJSON on
  stdout; nothing else. Suitable for piping into a harness (Gantry and
  siblings). Non-zero exit when any task failed or any error-severity
  diagnostic is present.

## Contract

- Each analyzer has a parser under `tools/check/parsers.ts`. The parser is
  tolerant: if structured output cannot be parsed, it returns no diagnostics
  and the task falls back to printing raw output on failure (the pre-Plan-A
  behavior).
- Fix exemplars for repo-specific rules live in `tools/check/fixes.ts`. For
  third-party rules the parser passes through whatever URL or help text the
  analyzer itself provides.
- If a parser finds any `severity: "error"` diagnostic, the containing task is
  reported as failed regardless of the analyzer's exit code. This lets us use
  analyzers' JSON outputs without losing their gating (fallow's `--format json`
  emits issues but exits 0; we restore the gate).
- New analyzers in the pipeline must ship a parser and, if they have rules
  worth calling out, entries in the fix registry. A missing parser is not an
  error but does forfeit the structured rendering.

## Consequences

- LLMs (and human readers) see the same fields from every analyzer. Spot-the-
  pattern becomes read-the-label.
- Harnesses get a machine-readable stream without having to keep up with each
  analyzer's upstream format changes.
- The parsers become a maintenance surface. Upstream format changes can break
  them silently (parsing returns zero diagnostics instead of throwing). The
  colocated tests in `parsers.test.ts` pin the contract per-analyzer with a
  realistic fixture.
- The fix registry is intentionally small. It gets a new entry only when a
  one-line exemplar materially helps — not for every rule under the sun.

## Alternatives considered

- **SARIF document.** Real SARIF is a single massive document; fine for batch
  processing, heavy for stdout streaming. NDJSON (one result per line) covers
  the same ground without the ceremony.
- **Leave each analyzer alone, paper over it in the harness.** Pushes cost
  into every harness that wants to read our output. Centralizing here is
  cheaper.
- **Use only each analyzer's exit code for pass/fail.** Fallow in `--format
  json` mode already demonstrates this is unreliable; structural checks on the
  parsed output are more trustworthy.

## Pointers

- `tools/check/check.ts` — orchestrator and CLI entry
- `tools/check/diagnostics.ts` — type + pretty/JSON formatters
- `tools/check/parsers.ts` — per-analyzer parsers
- `tools/check/fixes.ts` — rule → fix-exemplar + docs-link registry
- `tools/check/parsers.test.ts` — contract tests per analyzer
- `tools/check/README.md` — how to extend the pipeline
