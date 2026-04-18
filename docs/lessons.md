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

### Lesson: oxlint-tsgolint ≥ 0.17.0 panics on our tree

**What happened:** After the root `tsconfig.json` was fixed to actually include the workspace, `pnpm check:full` started running tsgolint for real — which turned out to panic mid-output (`Bad UTF-16 character offset. Line: 97, character: 75.` from `cmd/tsgolint/main.go:255`). The panic fires while `printDiagnostic` tries to locate a diagnostic's source range, and it's inside a per-diagnostic goroutine, so when one crashes the process exits and every finding that was still buffered is dropped. At 0.21.1 the run showed ~186 findings before the panic; at 0.16.0 the same tree reports 325.

**What fixed it:** Pinned `oxlint-tsgolint` to `0.16.0` in the root `package.json`. Bisected versions 0.15.0 → 0.21.1; panic was introduced in 0.17.0 and still present at 0.21.1. Holding at 0.16.0 until upstream fixes the range computation — track via <https://github.com/oxc-project/tsgolint/issues>.

**Potential next step:**

- [ ] doc: revisit the pin after the next oxlint-tsgolint minor release; unpin when a clean run reproduces
- [x] no action needed (beyond the pin)

**Related:** none (no upstream issue filed yet; if this recurs, file one with the full trace and a minimal repro from `packages/harness-claude-code/src/subprocess.ts`).
