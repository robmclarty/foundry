import type { diagnostic, severity } from './diagnostics.ts'
import { lookup_fix } from './fixes.ts'

type parser = (output: string) => readonly diagnostic[]

// JSON parse boundary: the type parameter is an ergonomic call-site hint
// for the expected shape. JSON.parse returns `any`, so narrowing to T is
// inherent to this helper; callers treat parsed values as a best-effort
// shape and guard their own reads.
// oxlint-disable-next-line typescript-eslint/no-unnecessary-type-parameters, typescript-eslint/no-unsafe-type-assertion
const safe_json_parse = <T,>(raw: string): T | null => {
  try {
    // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

const normalize_severity = (raw: string | undefined): severity => {
  if (raw === 'warning' || raw === 'warn') return 'warning'
  if (raw === 'info' || raw === 'note') return 'info'
  return 'error'
}

const TSC_LINE = /^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+TS(\d+):\s+(.*)$/

const parse_tsc: parser = (out) => {
  const diags: diagnostic[] = []
  for (const raw of out.split('\n')) {
    const m = TSC_LINE.exec(raw)
    if (!m) continue
    const [, file, line, col, sev, code, message] = m
    diags.push({
      tool: 'typecheck',
      rule: `TS${code}`,
      file: file ?? null,
      line: Number(line),
      col: Number(col),
      severity: sev === 'warning' ? 'warning' : 'error',
      message: message ?? '',
      fix: null,
      docs: `https://typescript.tv/errors/#TS${code}`,
    })
  }
  return diags
}

type oxlint_json = {
  diagnostics?: ReadonlyArray<{
    message?: string
    code?: string
    severity?: string
    url?: string
    help?: string
    filename?: string
    labels?: ReadonlyArray<{ span?: { line?: number; column?: number } }>
  }>
}

// Same JSON boundary: T is the diagnostic shape the caller expects to
// find inside `{ diagnostics: T[] }`. Used by oxlint + agnix parsers.
// oxlint-disable-next-line typescript-eslint/no-unnecessary-type-parameters
const parse_json_diagnostics_list = <T,>(out: string): readonly T[] => {
  const start = out.indexOf('{')
  if (start < 0) return []
  const parsed = safe_json_parse<{ diagnostics?: readonly T[] }>(out.slice(start))
  return parsed?.diagnostics ?? []
}

type oxlint_diagnostic = NonNullable<oxlint_json['diagnostics']>[number]

const oxlint_diagnostic_to_diagnostic = (d: oxlint_diagnostic): diagnostic => {
  const rule = d.code ?? null
  const span = d.labels?.[0]?.span
  const entry = lookup_fix(rule)
  const help = d.help !== undefined && d.help !== '' ? ` (${d.help})` : ''
  return {
    tool: 'oxlint',
    rule,
    file: d.filename ?? null,
    line: span?.line ?? null,
    col: span?.column ?? null,
    severity: normalize_severity(d.severity),
    message: `${d.message ?? ''}${help}`.trim(),
    fix: entry?.fix ?? null,
    docs: entry?.docs ?? d.url ?? null,
  }
}

const parse_oxlint: parser = (out) =>
  parse_json_diagnostics_list<oxlint_diagnostic>(out).map(oxlint_diagnostic_to_diagnostic)

type ast_grep_match = {
  file?: string
  ruleId?: string
  severity?: string
  message?: string
  note?: string
  range?: { start?: { line?: number; column?: number } }
}

const ast_grep_match_to_diagnostic = (match: ast_grep_match): diagnostic => {
  const rule = match.ruleId ?? null
  const entry = lookup_fix(rule)
  const start = match.range?.start
  return {
    tool: 'ast-grep',
    rule,
    file: match.file ?? null,
    line: start?.line != null ? start.line + 1 : null,
    col: start?.column != null ? start.column + 1 : null,
    severity: normalize_severity(match.severity),
    message: match.message ?? '',
    fix: entry?.fix ?? null,
    docs: entry?.docs ?? (rule !== null && rule !== '' ? `tools/ast-grep/rules/${rule}.yml` : null),
  }
}

const parse_ast_grep: parser = (out) => {
  const diags: diagnostic[] = []
  for (const raw of out.split('\n')) {
    const trimmed = raw.trim()
    if (!trimmed.startsWith('{')) continue
    const match = safe_json_parse<ast_grep_match>(trimmed)
    if (match) diags.push(ast_grep_match_to_diagnostic(match))
  }
  return diags
}

type agnix_json = {
  diagnostics?: ReadonlyArray<{
    level?: string
    rule?: string
    file?: string
    line?: number
    column?: number
    message?: string
    suggestion?: string
  }>
}

type agnix_diagnostic = NonNullable<agnix_json['diagnostics']>[number]

const agnix_diagnostic_to_diagnostic = (d: agnix_diagnostic): diagnostic => {
  const rule = d.rule ?? null
  return {
    tool: 'agnix',
    rule,
    file: d.file ?? null,
    line: d.line ?? null,
    col: d.column ?? null,
    severity: normalize_severity(d.level),
    message: d.message ?? '',
    fix: d.suggestion ?? null,
    docs: rule !== null && rule !== ''
      ? `https://github.com/carlrannaberg/agnix/blob/main/docs/rules/${rule}.md`
      : null,
  }
}

const parse_agnix: parser = (out) =>
  parse_json_diagnostics_list<agnix_diagnostic>(out).map(agnix_diagnostic_to_diagnostic)

const MD_LINE = /^(.+?):(\d+)(?::(\d+))?\s+(?:error\s+|warning\s+)?(MD\d{3})\/[\w-]+\s+(.*)$/

const parse_markdownlint: parser = (out) => {
  const diags: diagnostic[] = []
  for (const raw of out.split('\n')) {
    const m = MD_LINE.exec(raw)
    if (!m) continue
    const [, file, line, col, rule, message] = m
    diags.push({
      tool: 'markdownlint',
      rule: rule ?? null,
      file: file ?? null,
      line: Number(line),
      col: col !== undefined && col !== '' ? Number(col) : null,
      severity: 'error',
      message: message ?? '',
      fix: null,
      docs: `https://github.com/DavidAnson/markdownlint/blob/main/doc/${(rule ?? '').toLowerCase()}.md`,
    })
  }
  return diags
}

type knip_issue_symbol = {
  symbol?: string
  line?: number
  col?: number
}

type knip_json = {
  files?: readonly string[]
  issues?: ReadonlyArray<{
    file?: string
    symbols?: readonly knip_issue_symbol[]
  }>
}

const knip_file_diag = (file: string): diagnostic => ({
  tool: 'knip',
  rule: 'unused-file',
  file,
  line: null,
  col: null,
  severity: 'warning',
  message: 'file has no reachable entry point',
  fix: 'delete the file or declare it as an entry in knip.json',
  docs: 'https://knip.dev/guides/handling-issues',
})

const knip_symbol_diag = (file: string | null, sym: knip_issue_symbol): diagnostic => ({
  tool: 'knip',
  rule: 'unused-export',
  file,
  line: sym.line ?? null,
  col: sym.col ?? null,
  severity: 'warning',
  message: sym.symbol !== undefined && sym.symbol !== '' ? `unused export: ${sym.symbol}` : 'unused export',
  fix: 'remove the export or import it somewhere that matters',
  docs: 'https://knip.dev/guides/handling-issues',
})

const parse_knip: parser = (out) => {
  const start = out.indexOf('{')
  if (start < 0) return []
  const parsed = safe_json_parse<knip_json>(out.slice(start))
  if (!parsed) return []
  const file_diags = (parsed.files ?? []).map(knip_file_diag)
  const symbol_diags = (parsed.issues ?? []).flatMap((issue) =>
    (issue.symbols ?? []).map((sym) => knip_symbol_diag(issue.file ?? null, sym))
  )
  return [...file_diags, ...symbol_diags]
}

type fallow_issue = {
  path?: string
  export_name?: string
  line?: number
  col?: number
}

type fallow_clone_instance = {
  file?: string
  start_line?: number
  start_col?: number
}

type fallow_health_finding = {
  path?: string
  name?: string
  line?: number
  col?: number
  cyclomatic?: number
  cognitive?: number
  severity?: string
}

type fallow_json = {
  schema_version?: number
  check?: {
    unused_files?: readonly fallow_issue[]
    unused_exports?: readonly fallow_issue[]
    unused_types?: readonly fallow_issue[]
    unresolved_imports?: readonly fallow_issue[]
  }
  dupes?: {
    clone_groups?: ReadonlyArray<{ instances?: readonly fallow_clone_instance[] }>
  }
  health?: {
    findings?: readonly fallow_health_finding[]
  }
}

const extract_trailing_json = (raw: string): string | null => {
  const match = raw.match(/\n\{[\s\S]*\}\s*$/)
  if (match) return match[0].trim()
  const idx = raw.indexOf('{')
  return idx >= 0 ? raw.slice(idx) : null
}

const push_fallow_issue = (
  diags: diagnostic[],
  rule: string,
  issue: fallow_issue,
  message: string,
  fix: string,
): void => {
  diags.push({
    tool: 'fallow',
    rule,
    file: issue.path ?? null,
    line: issue.line ?? null,
    col: issue.col ?? null,
    severity: 'error',
    message,
    fix,
    docs: 'https://fallow.dev',
  })
}

const FALLOW_CHECK_MESSAGES: Readonly<
  Record<string, { readonly rule: string; readonly message: (i: fallow_issue) => string; readonly fix: string }>
> = {
  unused_files: {
    rule: 'unused-file',
    message: () => 'file has no reachable entry point',
    fix: 'delete the file or declare it as an entry in package.json / tsconfig',
  },
  unused_exports: {
    rule: 'unused-export',
    message: (i) => `exported symbol "${i.export_name ?? '?'}" is not imported anywhere`,
    fix: 'remove the export or import it where it is meant to be used',
  },
  unused_types: {
    rule: 'unused-type',
    message: (i) => `type "${i.export_name ?? '?'}" is declared but never used`,
    fix: 'delete the declaration or reference it where it belongs',
  },
  unresolved_imports: {
    rule: 'unresolved-import',
    message: (i) => `import does not resolve: "${i.export_name ?? '?'}"`,
    fix: 'fix the path or add the missing dependency',
  },
}

const parse_fallow_check_issues = (
  diags: diagnostic[],
  check: fallow_json['check'],
): void => {
  if (!check) return
  const sections: ReadonlyArray<keyof NonNullable<fallow_json['check']>> = [
    'unused_files',
    'unused_exports',
    'unused_types',
    'unresolved_imports',
  ]
  for (const key of sections) {
    const cfg = FALLOW_CHECK_MESSAGES[key]
    if (!cfg) continue
    for (const issue of check[key] ?? []) {
      push_fallow_issue(diags, cfg.rule, issue, cfg.message(issue), cfg.fix)
    }
  }
}

const clone_group_to_diagnostic = (
  group: { instances?: readonly fallow_clone_instance[] } | undefined,
  index: number,
): diagnostic | null => {
  const first = group?.instances?.[0]
  if (!first) return null
  return {
    tool: 'fallow',
    rule: 'clone-group',
    file: first.file ?? null,
    line: first.start_line ?? null,
    col: first.start_col ?? null,
    severity: 'error',
    message: `duplication clone group #${index + 1} — ${group?.instances?.length ?? 0} near-identical occurrences`,
    fix: 'extract the shared code into a function or module',
    docs: 'https://fallow.dev',
  }
}

const health_finding_to_diagnostic = (f: fallow_health_finding): diagnostic => ({
  tool: 'fallow',
  rule: 'complexity',
  file: f.path ?? null,
  line: f.line ?? null,
  col: f.col ?? null,
  severity: 'error',
  message: `function "${f.name ?? '?'}" exceeds complexity threshold (cyclomatic=${f.cyclomatic ?? '?'}, cognitive=${f.cognitive ?? '?'})`,
  fix: 'extract helper functions and flatten branching',
  docs: 'https://fallow.dev',
})

const parse_fallow: parser = (out) => {
  const json = extract_trailing_json(out)
  if (json === null || json === '') return []
  const parsed = safe_json_parse<fallow_json>(json)
  if (!parsed) return []
  const diags: diagnostic[] = []
  parse_fallow_check_issues(diags, parsed.check)
  const groups = parsed.dupes?.clone_groups ?? []
  groups.forEach((g, i) => {
    const diag = clone_group_to_diagnostic(g, i)
    if (diag) diags.push(diag)
  })
  for (const finding of parsed.health?.findings ?? []) {
    diags.push(health_finding_to_diagnostic(finding))
  }
  return diags
}

type vitest_json = {
  testResults?: ReadonlyArray<{
    name?: string
    assertionResults?: ReadonlyArray<{
      status?: string
      fullName?: string
      failureMessages?: readonly string[]
      location?: { line?: number; column?: number }
    }>
  }>
}

const parse_vitest: parser = (out) => {
  const start = out.indexOf('{')
  if (start < 0) return []
  const parsed = safe_json_parse<vitest_json>(out.slice(start))
  if (!parsed?.testResults) return []
  const diags: diagnostic[] = []
  for (const file of parsed.testResults) {
    for (const t of file.assertionResults ?? []) {
      if (t.status !== 'failed') continue
      diags.push({
        tool: 'vitest',
        rule: t.fullName ?? null,
        file: file.name ?? null,
        line: t.location?.line ?? null,
        col: t.location?.column ?? null,
        severity: 'error',
        message: (t.failureMessages ?? []).join('\n').trim() || 'test failed',
        fix: null,
        docs: null,
      })
    }
  }
  return diags
}

export const PARSERS: Readonly<Record<string, parser>> = {
  typecheck: parse_tsc,
  'typecheck-all': parse_tsc,
  oxlint: parse_oxlint,
  'ast-grep': parse_ast_grep,
  agnix: parse_agnix,
  markdownlint: parse_markdownlint,
  knip: parse_knip,
  fallow: parse_fallow,
  vitest: parse_vitest,
  'vitest-all': parse_vitest,
}
