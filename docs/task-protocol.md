# Task protocol

This document specifies the `.trailhead/task/<id>/` directory contract. It is the interface external harnesses (Gantry, Claude Code, Cursor, Codex, or any orchestrator that drives this repo from the outside) read and write against when they run a task end-to-end.

Trailhead itself does not populate `.trailhead/`. The directory is gitignored; a checkout of this repo on `main` contains no task state. Harnesses create, read, and prune task directories on their own schedule. What trailhead guarantees is that the shape described here will not drift without an ADR.

## Why a file-based protocol

Harnesses differ on almost everything — orchestration model, sandboxing strategy, which LLM drives which step, how they report to their own UIs. What they share is that they run the same kinds of artifacts through the same kinds of checks: a plan, a code diff, a verification result, an evaluator decision. Standardizing the on-disk shape of those artifacts means a harness can hand a task to a different harness mid-flight, a human can inspect any step without harness-specific tooling, and trailhead's tooling (`pnpm check:json`, ast-grep, fallow) can be consumed identically regardless of who invoked it.

Keep the contract thin. Harnesses are free to write additional files into the task directory; they must not require additional files to be present for interop.

## Directory layout

```text
.trailhead/
  task/
    <id>/
      plan.json              one task, one plan. Authored before any code changes.
      diff/                  code changes produced for this task
        <n>.patch            unified diff, UTF-8, repo-relative paths
        <n>.meta.json        metadata about <n>.patch (author, timestamp, parent)
      verifier/              machine-verifiable check results
        check.json           output of `pnpm check:json` captured verbatim
        <tool>.json          optional per-tool result (tsgo, tsgolint, vitest, etc.)
      evaluator/             human or LLM-judge decisions
        decision.json        accept / reject / revise with rationale
        review/              optional review artifacts (comments, screenshots)
```

- `<id>` is an opaque string chosen by the harness. Recommended: a short slug plus a timestamp or content hash. Trailhead imposes no structure on it beyond "safe as a single path segment" — no `/`, no leading `.`, no length above 128 bytes.
- `<n>` for diffs is a zero-padded monotonic counter (`01`, `02`, …). Diffs are append-only within a task; revisions produce a new `<n>.patch`, not an edit to a prior one.
- Every JSON artifact is UTF-8, LF line endings, 2-space indentation, trailing newline. Schemas below are sketches — harnesses may add fields, but the named fields must carry the specified meanings.

## Artifact schemas

### `plan.json`

The task's intent, captured before code changes. One file per task.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Matches the directory name. |
| `created_at` | string (RFC 3339) | UTC. |
| `harness` | string | Identifier of the tool that authored the plan (e.g. `"gantry@0.3.1"`, `"claude-code"`). |
| `goal` | string | One-paragraph statement of the outcome. |
| `constraints` | string[] | Invariants the task must respect (e.g. `"no new dependencies"`, `"no changes under packages/config"`). Optional. |
| `acceptance` | string[] | Testable conditions the verifier will check. |
| `inputs` | object | Opaque to trailhead. Harness-specific context (issue links, prompt text, parent task id, etc.). |

A plan is immutable once written. Replanning produces a new task id.

### `diff/<n>.patch`

A unified diff produced against the repo state at the task's start. Conventions:

- Patches are in `git diff` format (`--no-renames` optional; include file mode changes). UTF-8 only.
- Paths are repo-relative, forward-slash separated.
- A task may have one diff (the common case) or several (for iterative edits). The last accepted `<n>.patch` is the task's result.

### `diff/<n>.meta.json`

| Field | Type | Notes |
| --- | --- | --- |
| `n` | integer | Matches the filename. |
| `created_at` | string (RFC 3339) | UTC. |
| `parent_commit` | string | Git SHA the patch applies onto. |
| `author` | string | Harness identifier plus, optionally, the model id (`"claude-code:claude-opus-4-7"`). |
| `summary` | string | Short description of what changed. |
| `supersedes` | integer \| null | `n` of the prior patch this revises, or null. |

### `verifier/check.json`

The verbatim capture of `pnpm check:json` (NDJSON per ADR 0002) run against the working tree after the diff is applied. Stored as an object with the NDJSON records in an array plus run metadata:

| Field | Type | Notes |
| --- | --- | --- |
| `command` | string | Exact command invoked (e.g. `"pnpm check:json"`). |
| `started_at` | string (RFC 3339) | UTC. |
| `duration_ms` | integer | Wall time. |
| `exit_code` | integer | 0 on green. |
| `diagnostics` | object[] | The NDJSON records, one per entry. Shape in ADR 0002. |

### `verifier/<tool>.json` (optional)

Per-tool results harnesses want to preserve alongside `check.json`. Examples: `tsgo.json`, `tsgolint.json`, `vitest.json`, `coverage.json`. No required schema — but each file must include `command`, `started_at`, `duration_ms`, `exit_code`, and whatever structured output the tool produces (see the tool's own docs).

### `evaluator/decision.json`

The final call on the task.

| Field | Type | Notes |
| --- | --- | --- |
| `decision` | string | One of `"accepted"`, `"rejected"`, `"revise"`. |
| `decided_at` | string (RFC 3339) | UTC. |
| `evaluator` | string | `"human:<handle>"` or `"llm:<model-id>"`. |
| `rationale` | string | Why. Required regardless of outcome. |
| `diff_n` | integer | The `<n>` of the patch this decision applies to. |
| `next_action` | string \| null | For `"revise"`: a short instruction for the next iteration. Null otherwise. |

### `evaluator/review/` (optional)

Freeform review material — PR-style comments, screenshots, review notes, LLM critiques. Not consumed by trailhead; harnesses may standardize on subpaths here (e.g. `review/comments.jsonl`) but interop does not depend on it.

## Lifecycle

1. Harness creates `.trailhead/task/<id>/` and writes `plan.json`.
2. Harness produces `diff/01.patch` + `diff/01.meta.json`, applies it to the working tree.
3. Harness runs `pnpm check:json` and captures `verifier/check.json`; optionally runs other tools into `verifier/<tool>.json`.
4. Evaluator (human or LLM judge) reads the plan, diff, and verifier output, writes `evaluator/decision.json`.
5. On `"revise"`: goto step 2 with `n = 02`, `supersedes = 01`. On `"accepted"` or `"rejected"`: task is terminal.

Harnesses may short-circuit (e.g. reject before running the verifier) as long as the artifacts they do write conform.

## What this is not

- Not a task queue, not a scheduler, not a runner. Those are the harness's job.
- Not a git replacement. The accepted patch still has to land as a commit through whatever the harness's normal workflow is (PR, direct push, etc.).
- Not a place for persistent repo state. `.trailhead/` is gitignored on purpose; anything that should outlive a task belongs in `docs/`, `tools/`, or a commit.

## Changes to this contract

Breaking changes require an ADR under `docs/decisions/`. Adding optional fields to existing schemas does not. If a harness needs something the contract does not express, write it under an unused path (e.g. `evaluator/review/<custom>`) before proposing a schema change.
