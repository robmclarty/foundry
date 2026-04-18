import { styleText } from 'node:util'

export type severity = 'error' | 'warning' | 'info'

export type diagnostic = {
  readonly tool: string
  readonly rule: string | null
  readonly file: string | null
  readonly line: number | null
  readonly col: number | null
  readonly severity: severity
  readonly message: string
  readonly fix: string | null
  readonly docs: string | null
}

const severity_color = (s: severity): 'red' | 'yellow' | 'gray' =>
  s === 'error' ? 'red' : s === 'warning' ? 'yellow' : 'gray'

const format_location = (d: diagnostic): string => {
  if (d.file === null || d.file === '') return '(no location)'
  const line = d.line !== null ? `:${d.line}` : ''
  const col = d.col !== null ? `:${d.col}` : ''
  return `${d.file}${line}${col}`
}

export const format_diagnostic_pretty = (d: diagnostic): string => {
  const rule_suffix = d.rule !== null && d.rule !== '' ? ` ${d.rule}` : ''
  const head = styleText(
    severity_color(d.severity),
    `${d.severity} ${d.tool}${rule_suffix}  ${format_location(d)}`,
  )
  const lines = [head, `  violation: ${d.message !== '' ? d.message : '(no message)'}`]
  if (d.fix !== null && d.fix !== '') lines.push(`  fix:       ${d.fix}`)
  if (d.docs !== null && d.docs !== '') lines.push(`  docs:      ${d.docs}`)
  return lines.join('\n')
}

export const format_diagnostic_json = (d: diagnostic): string =>
  JSON.stringify({
    tool: d.tool,
    rule: d.rule,
    file: d.file,
    line: d.line,
    col: d.col,
    severity: d.severity,
    message: d.message,
    fix: d.fix,
    docs: d.docs,
  })
