# Conventions

Every rule below is either enforced by a linter (linked where applicable) or will be when a pattern emerges. This doc is a reference, not a rulebook the LLM is expected to read on every task — the linters are the active enforcement.

## Language level

### TypeScript strict mode

All of it. Non-negotiable. Enforced by `packages/config/tsconfig/base.json`:

- `strict: true`
- `noUncheckedIndexedAccess: true` — `arr[0]` has type `T | undefined`, not `T`. Yes, it's noisy. No, we don't turn it off.
- `exactOptionalPropertyTypes: true` — `{ foo?: string }` does not include `{ foo: undefined }`. If you mean both, say both.
- `verbatimModuleSyntax: true` — `import type` is mandatory for type-only imports
- `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`, `useUnknownInCatchVariables`

### ESM only

- `"type": "module"` in every package
- No `require`, no `module.exports`
- File extensions in imports are omitted in source (TS), added in output by the compiler when needed

### Node 22 minimum

`--experimental-strip-types` runs TypeScript directly. No tsx, ts-node, or build step in the dev loop.

## Style level

### Functional and procedural, no classes

No `class`, no `this`, no `extends` (interface extension is fine). Enforced by ast-grep rules `no-class-declaration`, `no-extends-inheritance`, `no-this-keyword`.

If you think you need a class:

- **Records with functions:** define a `type` for the data, free functions that operate on it
- **Closures:** factory function that returns an object of functions over shared private state
- **Modules:** one file, multiple exported functions, no state at all

```ts
// Instead of:
class Counter {
  private count = 0
  increment() { this.count++ }
  get() { return this.count }
}

// Write:
type Counter = { count: number }
const make_counter = (): Counter => ({ count: 0 })
const increment = (c: Counter): Counter => ({ count: c.count + 1 })
const get_count = (c: Counter): number => c.count

// Or with a closure:
const make_counter = () => {
  let count = 0
  return {
    increment: () => { count++ },
    get: () => count,
  }
}
```

### Naming

- `snake_case` — variables, functions, parameters, object keys (unless an API demands otherwise)
- `PascalCase` — types, type aliases, interfaces, type-like exports
- `SCREAMING_SNAKE_CASE` — module-level constants, environment variable names
- `kebab-case` — file names, package names, directory names

File names match their primary export: `make_greeting.ts` exports `make_greeting`. Multi-export modules use a descriptive file name (`greetings.ts`).

### One public entry per package

Every package has a single `src/index.ts` that re-exports its public API. Internal modules live beside it; nothing outside the package reaches past `index.ts`.

```text
packages/foo/
  src/
    index.ts        ← public API re-exports
    helper.ts       ← internal, not re-exported
    helper.test.ts
```

Cross-package imports go through the scoped name, not relative paths. Enforced by `no-cross-package-relative-import`.

```ts
// good
import { make_greeting } from '@app/example-lib'

// bad — caught by ast-grep
import { make_greeting } from '../../example-lib/src/index.ts'
```

### Named exports, not default

Default exports are an LLM search hazard — the import name doesn't have to match the export, so grep loses the trail. Enforced by `no-default-export` with framework exceptions in `ignores`.

### Tests live in `__tests__/` folders

Every `src/` (or nested) directory that contains testable code also contains a `__tests__/` subdirectory holding its `*.test.ts` files. The test file is named after the source: `foo.ts` → `__tests__/foo.test.ts` in the same directory.

```text
packages/foo/src/
  index.ts
  helper.ts
  __tests__/
    helper.test.ts
  engine/
    run.ts
    __tests__/
      run.test.ts
```

Why this and not plain colocation (`foo.ts` + `foo.test.ts` side-by-side): grouping tests under `__tests__/` keeps the source-file listing clean at a glance, makes `tsc --build` / `knip` entry-point globs simpler, and matches the vitest `include` pattern (`**/__tests__/**/*.{test,spec}.ts`). Enforced by `tests-in-tests-folder`.

### No console in packages

Libraries don't log. Apps do. Enforced by `no-console-in-packages`. If a library needs to emit information, it returns it or accepts a logger parameter.

## Data and validation

### Zod at the boundary

External input — HTTP request bodies, env vars, files, stdin, third-party APIs — goes through a Zod schema before anything else touches it. Types inside the boundary are inferred from schemas, not declared separately.

```ts
import { z } from 'zod'

const USER_SCHEMA = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
})

export type User = z.infer<typeof USER_SCHEMA>

export const parse_user = (raw: unknown): User => USER_SCHEMA.parse(raw)
```

`no-untyped-json-parse` (warning) catches raw `JSON.parse` calls that aren't wrapped in a schema.

### `readonly` by default

All record fields, all arrays that don't need mutation, all parameter types. Mutation is a choice, not a default.

```ts
// good
type Config = {
  readonly port: number
  readonly hosts: readonly string[]
}

// avoid
type Config = {
  port: number
  hosts: string[]
}
```

### No `any`, no `!`

`any` erases type information; `!` asserts a nullable into a non-nullable without checking. Both are code smells. Enforced by oxlint (`typescript/no-explicit-any`, `typescript/no-non-null-assertion`) as errors in source, off in tests.

Use `unknown` when you genuinely don't know, and narrow with Zod or a type guard.

## Testing

### Vitest, node environment, no globals

`test`, `expect`, `describe` are imported explicitly from `vitest`. No implicit globals. The `globals: false` setting in the vitest config makes this a compile error if you forget.

### Test what matters, not coverage numbers

Coverage threshold is 70% lines/branches/functions/statements in the root vitest config. That's a floor, not a target. A package at 72% where every test is a copy of `expect(true).toBe(true)` is worse than 50% with meaningful tests.

### One behavior per test

```ts
// good
test('returns the default message when none given', () => { ... })
test('honors the custom message', () => { ... })

// avoid
test('make_greeting works', () => {
  // seven assertions testing different cases
})
```

If a test fails, the test name should tell you what regressed.

## Dependencies

### Check before adding

Before `pnpm add`, run `pnpm why <pkg>` — it's often already installed as a transitive. If it is, you can add it to your package's `dependencies` without increasing the lockfile.

### Workspace protocol for internal packages

```json
"@app/other-lib": "workspace:*"
```

Never pin internal packages to version numbers. The whole point of the monorepo is that internal versions move together.

### knip catches forgotten deps

`pnpm check:full` runs knip, which reports packages in your `package.json` that aren't imported. Remove them. Dependencies accumulate silently otherwise.

## Git

### Commit style

The repo has no opinion on commit message format. Don't add a conventional-commits linter to the check pipeline unless the team agrees — it's the kind of rule that slows the loop without catching real problems.

### The check pipeline must pass

`pnpm check:full` should pass before every commit. The repo does not enforce this via git hooks out of the box — add Lefthook or Husky per-project if you want a hard gate. An LLM working in this repo should always run the check before declaring a task done.

## ast-grep rule message format

Every rule under `tools/ast-grep/rules/` carries a `message:` that is self-contained on a single line and answers three questions in this order:

1. **What not to do** — a short imperative ("Don't use `class`.", "Wrap JSON.parse in a Zod schema:").
2. **What to do instead** — a literal, runnable one-liner exemplar in backticks. Not a description of the fix; the fix itself.
3. **Where to read more** — `See docs/conventions.md#<anchor>.`

```yaml
message: "Don't use `this`. Pass state explicitly: `const increment = (c: counter): counter => ({ count: c.count + 1 })`. See docs/conventions.md#functional-and-procedural-no-classes."
```

Why the exemplar matters: the message becomes the `violation` field in the normalized diagnostic stream (ADR 0002). An LLM reading `pnpm check` output or the NDJSON stream sees the fix shape without having to follow the link. The docs link is there for humans and deeper context; the exemplar is the fast path.

The `fix` and `docs` fields in `tools/check/fixes.ts` are a second copy of this information keyed by rule id, consumed by the check renderer when the analyzer output lacks structured fix info. Keep the two sources consistent — if you edit a rule message, edit the fixes entry too.

Longer rationale belongs in the rule's `note:` block, which consumers show on request (ast-grep's own output) but we don't surface in the terminal stream.
