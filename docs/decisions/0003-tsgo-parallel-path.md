# 0003. tsgo as a non-blocking parallel typecheck

- **Status:** accepted
- **Date:** 2026-04-17
- **Deciders:** repo author

## Context

Microsoft's native Go rewrite of TypeScript (shipped as
`@typescript/native-preview`, binary `tsgo`) is 5–10× faster than the existing
JavaScript compiler on large projects. The target is TS 7 GA, but the preview
builds are usable today — roughly feature-complete for emit-and-check of
idiomatic TypeScript, with occasional drift on exotic type-system edge cases.

The companion package `oxlint-tsgolint` ships a `tsgolint` binary — the
type-aware lint rules from `typescript-eslint` reimplemented on top of `tsgo`,
covering 59 of 61 rules in the type-aware preset per the Socket benchmark. The
same speed advantage over the JavaScript-based ESLint type-aware pipeline
applies here.

We want the signal from both without gating the repo's feedback loop on
preview builds that could break on a daily release.

## Decision

Three wiring changes:

1. **tsgo runs in parallel with tsc in every check mode**, as a non-blocking
   task. Failure prints the output under the standard diagnostic divider but
   does not flip the exit code of `pnpm check`.
2. **tsgolint runs in `check:full` only**, as a blocking task. It is slower
   than oxlint (needs program info) and overlaps with no other analyzer, so
   it earns a slot in the pre-commit/CI mode.
3. **No behavior change for consumers of `pnpm check:json`** — non-blocking
   task diagnostics still stream as NDJSON; it is the exit code that ignores
   them.

The non-blocking contract is encoded on the task:

```ts
type check_task = {
  // ... existing fields ...
  readonly non_blocking?: boolean
}
```

The runner separates results into `failures` and `soft_failures`; only
`failures` counts toward the exit code. The pretty printer shows soft
failures with a yellow `!` badge and a `(non-blocking)` tag; JSON mode treats
them identically to blocking failures at the diagnostic level (they are still
errors), but at the process level they don't gate.

## Promotion criteria for tsgo

Flip `non_blocking: false` on the `tsgo` task when **all** of these hold:

1. `@typescript/native-preview` has been promoted to stable (`typescript@7` on
   the `latest` tag), or an equivalent stable release channel exists.
2. Three consecutive weeks of green `pnpm check` runs across this repo with
   the preview binary, no disagreements with tsc on the scanned repo.
3. The preview's release cadence has moved off `-dev.YYYYMMDD.N` tags.

When flipping, drop tsc from the default fast mode (`tsgo` replaces it; keep
both in `check:full` for a release cycle to catch regressions).

## Consequences

- The fast check gets a second typechecker's opinion for free on the common
  path, at roughly the same wall time as tsc today (they run in parallel).
- When tsgo and tsc disagree, the tsc result wins for gating. The tsgo output
  surfaces the disagreement so the author can investigate — often the tsgo
  preview has caught up to something that a tsc version bump will later
  reflect.
- `check:full` is about 600ms slower on this empty scaffold due to tsgolint.
  On a real project it will be noticeably more. tsgolint staying in `full`
  only means the sub-second inner loop stays sub-second.
- Two new dev dependencies: `@typescript/native-preview` and
  `oxlint-tsgolint`. Both are versioned and locked through pnpm; the preview
  channel's daily tag rotation is a maintenance surface — flip to a specific
  pinned release when one is cut.

## Alternatives considered

- **Replace tsc outright with tsgo.** Too early — the preview binary still
  has known gaps. When GA lands, take it.
- **Gate on tsgo.** Same problem; one regression in a daily build kills the
  feedback loop.
- **Run tsgolint in fast mode.** It needs the whole program, which pulls in
  `node_modules` resolution and blows past the <10s fast-mode budget on
  realistic repos.
- **Use ESLint with type-aware rules.** The whole point of the stack is to
  avoid ESLint's startup cost. tsgolint gives the same rules at the speed we
  already expect from the rest of the pipeline.

## Pointers

- `tools/check/check.ts` — `non_blocking` flag and `soft_failures` handling
- `package.json` — `typecheck:tsgo`, `lint:tsgolint` scripts
- `docs/architecture.md` — check pipeline section mentions the parallel path
