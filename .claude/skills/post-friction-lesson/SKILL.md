---
name: post-friction-lesson
description: Record a friction point in docs/lessons.md when something about this repo's structure, tooling, or conventions surprised you or caused a mistake. Use after you recover from confusion, before starting the next task. This is the cheapest adaptation mechanism and always appropriate — even if no rule or structural change follows.
allowed-tools: Read, Edit, Write, Bash(git add *), Bash(git commit *), Bash(git status*), Bash(pnpm check*)
---

# post-friction-lesson

Appends a dated entry to `docs/lessons.md`. This is the first-line adaptation mechanism: whenever something in the repo confuses you, caused a mistake, or took longer than it should have, log it.

## When to use this skill

Always, when any of these happen:

- You made the same mistake twice in one session
- A rule fired and you had to re-read its `note:` to understand it
- You searched for code and didn't find it where you expected
- The check command told you something was wrong in a way that wasn't actionable
- A convention in `docs/conventions.md` wasn't enforced and you violated it
- You hand-copied from an existing package instead of running the scaffolder (and it caused a problem)

## When NOT to use this skill

- Bugs in the code you're writing (those belong in the code or its commit message)
- External library issues (those belong upstream)
- Preferences that aren't mistakes ("I wish prettier did X")

## The entry format

`docs/lessons.md` is append-only. Add a new entry at the top under the date heading:

```markdown
## 2026-04-17

### Lesson: <short title>

**What happened:** <one or two sentences about the confusion>

**What fixed it:** <what resolved the confusion>

**Potential next step:**
- [ ] rule: <propose an ast-grep rule if the pattern will repeat>
- [ ] doc: <add a sentence to docs/conventions.md or docs/architecture.md>
- [ ] structure: <open an ADR if the layout itself is wrong>
- [x] no action needed — just noting it

**Related:** <link to PR, commit, rule id, or "none">
```

## Steps

1. **Pause.** Don't log a lesson mid-problem. Finish the current task, verify with `pnpm check`, then circle back.

2. **Read the last few entries** in `docs/lessons.md` before writing yours. If the same lesson is already there with a different framing, update the existing entry rather than adding a duplicate (bump its date in the heading, add to "What fixed it").

3. **Write the entry.** Keep it tight — one short paragraph per section. A lesson that takes five minutes to read won't get read.

4. **Choose a next step.**
   - *No action needed* is a valid choice. Some friction is just mine-sweeping, and logging it is enough.
   - *Rule* is right when the pattern will repeat and is structurally detectable. Use the `propose-ast-grep-rule` skill next turn.
   - *Doc* is right when the convention exists but wasn't discoverable. Add the missing sentence.
   - *Structure* is right when the repo layout itself was wrong. Open an ADR at `docs/decisions/<next-number>-<slug>.md`.

5. **Commit the lesson.** Even if you're in the middle of other work, lessons get committed separately. Commit message: `lesson: <short title>`.

## Why this matters

Silently working around confusion is how a codebase gets hostile. The LLM eats extra context figuring out the weird thing, the human never notices because it looked fine, and six months later nobody remembers why there's a third way to do something that two of the ways already cover.

Logging friction takes thirty seconds. Over a year it compounds into a repo that knows its own shape.

## Examples

Good entry:

```markdown
## 2026-04-17

### Lesson: scaffolder doesn't create the tsconfig reference entry

**What happened:** Ran `pnpm scaffold:package foo`, then ran `pnpm check` and got "Referenced project 'packages/foo' could not be found." in the root tsconfig error output.

**What fixed it:** Manually added `{ "path": "packages/foo" }` to the `references` array in `tsconfig.json`.

**Potential next step:**
- [x] bug: fix `tools/scaffold/package.ts` to update the root tsconfig references array

**Related:** none yet
```

Bad entry (too vague, no action):

```markdown
## 2026-04-17

### Lesson: tsconfig was confusing

tsconfig was confusing today.
```
