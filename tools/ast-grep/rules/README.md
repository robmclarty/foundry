# ast-grep rules

Project-specific structural lints. These grow over time as friction emerges — that's the point.

## The rules that ship with this template

| Rule                              | Catches                                                                          |
|-----------------------------------|----------------------------------------------------------------------------------|
| `no-class-declaration`            | `class X { ... }` anywhere in source                                              |
| `no-extends-inheritance`          | `class X extends Y` (belt-and-suspenders)                                         |
| `no-implements-keyword`           | `class X implements Y` (caught even if somebody bypasses `no-class-declaration`)  |
| `no-this-keyword`                 | runtime `this` references                                                         |
| `no-default-export`               | `export default ...` in source files                                              |
| `no-cross-package-relative-import`| `import ... from '../../../other-package'`                                        |
| `no-console-in-packages`          | console calls in `packages/*` (apps are fine)                                     |
| `no-untyped-json-parse`           | `JSON.parse` not wrapped in a Zod schema (warning)                                |
| `no-require`                      | CommonJS `require(...)` / `module.exports` / `exports.foo` — ESM-only enforcement |
| `no-throw-in-step`                | `throw` statements in `packages/foundry-core/src/primitives/**`; use `Result<T>`  |
| `tests-in-tests-folder`           | `*.test.ts` / `*.spec.ts` files outside a sibling `__tests__/` directory          |

## How rules fit into the overall strategy

There are three linters operating at different levels:

1. **oxlint** — general-purpose JS/TS correctness, the ~720 rules every project wants
2. **ast-grep** — *this directory* — project-specific structural patterns, things oxlint has no opinion about
3. **agnix** — validates agent configuration (CLAUDE.md, SKILL.md, MCP configs)

A rule belongs here when:

- It reflects a decision this repo has made that most projects haven't
- You can express it structurally (AST shape), not just by text matching
- Repeating the confusion in a CLAUDE.md instruction would be a waste of tokens

A rule does NOT belong here when:

- oxlint already covers it
- It needs type information (use `tsc` or a real TS-aware tool)
- It's a one-off — two occurrences don't justify a rule; patterns do

## Adding a rule

Use the `propose-ast-grep-rule` Claude skill, or manually:

1. Create `tools/ast-grep/rules/<kebab-case-id>.yml`
2. The `id` field must match the filename (minus `.yml`)
3. Write the rule against the [ast-grep YAML spec](https://ast-grep.github.io/guide/rule-config.html)
4. Always include a `note:` block explaining the rationale — LLMs read notes to decide whether to propose a fix or a suppression
5. Run `pnpm exec ast-grep scan --rule-id <your-id>` to preview what it catches
6. Add at least one positive and one negative test case under `tools/ast-grep/tests/` (see the tree-sitter docs)
7. If the rule introduces a breaking expectation for existing code, fix the existing code in the same commit

## Testing rules

```bash
pnpm exec ast-grep scan                     # all rules, full repo
pnpm exec ast-grep scan --rule-id <id>       # one rule
pnpm exec ast-grep test                      # run snapshots under tools/ast-grep/tests/
```

## When a rule fires on code you think is correct

The four options, in preference order:

1. **Fix the code.** Usually the rule is right.
2. **Fix the rule.** If the rule has a false positive, make it more precise. This is how the rule improves.
3. **Narrow with `ignores`.** If a specific directory or file genuinely shouldn't have the rule applied, add it to the rule's `ignores` field with a comment explaining why.
4. **Suppress with a trailing `// ast-grep-ignore: <rule-id>` comment on the offending line.** Last resort, only when the exception is truly local. The colon-and-rule-id form is required — bare `ast-grep-ignore` (no rule ID) is itself banned by ast-grep's built-in `no-suppress-all` check, because global suppressions are too broad to review later.

Never silently delete a rule because it's inconvenient. If a rule becomes consistently wrong, it's evidence the decision behind it needs to be revisited — open an ADR in `docs/decisions/` and discuss.
