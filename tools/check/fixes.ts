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
}

export const lookup_fix = (rule: string | null): fix_entry | null =>
  rule !== null && rule !== '' ? FIXES[rule] ?? null : null
