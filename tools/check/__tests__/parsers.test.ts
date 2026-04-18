import { describe, expect, test } from 'vitest'

import { PARSERS } from '.././parsers.ts'

describe('parsers', () => {
  test('typecheck parses tsc error lines with file/line/col/code', () => {
    const out = `src/bad.ts(1,14): error TS2322: Type 'number' is not assignable to type 'string'.`
    const diags = PARSERS['typecheck']?.(out) ?? []
    expect(diags).toHaveLength(1)
    expect(diags[0]).toMatchObject({
      tool: 'typecheck',
      rule: 'TS2322',
      file: 'src/bad.ts',
      line: 1,
      col: 14,
      severity: 'error',
    })
  })

  test('oxlint parses JSON diagnostics with rule and url', () => {
    const out = JSON.stringify({
      diagnostics: [
        {
          message: 'unused variable',
          code: 'eslint(no-unused-vars)',
          severity: 'warning',
          url: 'https://example.com/rule',
          filename: 'src/x.ts',
          labels: [{ span: { line: 5, column: 3 } }],
        },
      ],
    })
    const diags = PARSERS['oxlint']?.(out) ?? []
    expect(diags).toHaveLength(1)
    expect(diags[0]).toMatchObject({
      tool: 'oxlint',
      rule: 'eslint(no-unused-vars)',
      file: 'src/x.ts',
      line: 5,
      col: 3,
      severity: 'warning',
      docs: 'https://example.com/rule',
    })
  })

  test('ast-grep parses streaming JSON and bumps 0-indexed ranges to 1-indexed', () => {
    const out = JSON.stringify({
      file: 'src/x.ts',
      ruleId: 'no-class-declaration',
      severity: 'error',
      message: 'no classes',
      range: { start: { line: 0, column: 4 } },
    })
    const diags = PARSERS['ast-grep']?.(out) ?? []
    expect(diags).toHaveLength(1)
    expect(diags[0]).toMatchObject({
      tool: 'ast-grep',
      rule: 'no-class-declaration',
      file: 'src/x.ts',
      line: 1,
      col: 5,
      severity: 'error',
    })
    expect(diags[0]?.fix).toContain('factory function')
    expect(diags[0]?.docs).toContain('docs/conventions.md')
  })

  test('agnix parses JSON diagnostics and uses the suggestion field as fix', () => {
    const out = JSON.stringify({
      diagnostics: [
        {
          level: 'warning',
          rule: 'AS-010',
          file: '.claude/skills/foo/SKILL.md',
          line: 3,
          column: 1,
          message: 'missing trigger phrase',
          suggestion: 'Add "Use when [condition]"',
        },
      ],
    })
    const diags = PARSERS['agnix']?.(out) ?? []
    expect(diags).toHaveLength(1)
    expect(diags[0]).toMatchObject({
      tool: 'agnix',
      rule: 'AS-010',
      severity: 'warning',
      fix: 'Add "Use when [condition]"',
    })
  })

  test('markdownlint parses compact lines with or without the error keyword', () => {
    const out = [
      'docs/x.md:4 error MD022/blanks-around-headings Headings should be surrounded by blank lines',
      'docs/y.md:10:2 MD012/no-multiple-blanks Multiple consecutive blank lines',
    ].join('\n')
    const diags = PARSERS['markdownlint']?.(out) ?? []
    expect(diags).toHaveLength(2)
    expect(diags[0]?.rule).toBe('MD022')
    expect(diags[1]?.rule).toBe('MD012')
    expect(diags[1]?.line).toBe(10)
  })

  test('fallow extracts dead-code findings, clone groups, and complexity findings', () => {
    const out = [
      'INFO: some noise line',
      JSON.stringify({
        schema_version: 3,
        check: {
          unused_exports: [
            { path: 'src/a.ts', export_name: 'foo', line: 2, col: 1 },
          ],
        },
        dupes: {
          clone_groups: [
            { instances: [{ file: 'src/a.ts', start_line: 10, start_col: 1 }, { file: 'src/b.ts' }] },
          ],
        },
        health: {
          findings: [
            { path: 'src/a.ts', name: 'fn', line: 1, col: 1, cyclomatic: 20, cognitive: 15 },
          ],
        },
      }),
    ].join('\n')
    const diags = PARSERS['fallow']?.(out) ?? []
    const rules = diags.map((d) => d.rule)
    expect(rules).toEqual(['unused-export', 'clone-group', 'complexity'])
    expect(diags.every((d) => d.severity === 'error')).toBe(true)
  })
})
