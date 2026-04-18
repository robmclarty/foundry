type fix_entry = {
  readonly fix: string
  readonly docs: string
}

const CONVENTIONS = 'docs/conventions.md'

const FIXES: Readonly<Record<string, fix_entry>> = {
  'no-class-declaration': {
    fix: 'use a factory function plus a record type; see the Counter example',
    docs: `${CONVENTIONS}#functional-and-procedural-no-classes`,
  },
  'no-this-keyword': {
    fix: 'pass the record as the first argument of a free function',
    docs: `${CONVENTIONS}#functional-and-procedural-no-classes`,
  },
  'no-extends-inheritance': {
    fix: 'prefer composition or a union type over class inheritance',
    docs: `${CONVENTIONS}#functional-and-procedural-no-classes`,
  },
  'no-default-export': {
    fix: 'use a named export so grep can follow the symbol',
    docs: `${CONVENTIONS}#named-exports-not-default`,
  },
  'no-console-in-packages': {
    fix: 'return diagnostics as data or accept a logger parameter',
    docs: `${CONVENTIONS}#no-console-in-packages`,
  },
  'no-cross-package-relative-import': {
    fix: 'import via the scoped package name (e.g. `@app/other-lib`)',
    docs: `${CONVENTIONS}#one-public-entry-per-package`,
  },
  'no-untyped-json-parse': {
    fix: 'wrap in a Zod schema: `USER_SCHEMA.parse(JSON.parse(raw))`',
    docs: `${CONVENTIONS}#zod-at-the-boundary`,
  },
  'no-implements-keyword': {
    fix: 'drop `implements` and expose the shape as a module of free functions over a record type',
    docs: `${CONVENTIONS}#functional-and-procedural-no-classes`,
  },
  'no-require': {
    fix: 'use ESM `import ... from` / `export ...`; CommonJS is not supported in this workspace',
    docs: `${CONVENTIONS}#esm-only`,
  },
  'no-throw-in-step': {
    fix: 'return `err(...)` with a tagged StepError variant; never throw across a step boundary',
    docs: 'CLAUDE.md#result-discipline-load-bearing',
  },
  'tests-in-tests-folder': {
    fix: 'move the test into a `__tests__/` folder colocated next to the source it covers',
    docs: `${CONVENTIONS}#tests-live-in-__tests__-folders`,
  },
}

export const lookup_fix = (rule: string | null): fix_entry | null =>
  rule !== null && rule !== '' ? FIXES[rule] ?? null : null
