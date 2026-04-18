// Unit tests for extract_source — the recovery-tolerant code extractor
// inside example-bug-fix-benchmark's oracle. A prior run surfaced a cell
// failure where an ensemble synthesizer prefixed its answer with prose
// ("All three candidates are functionally identical..."), defeating the
// earlier anchored-regex strip_code_fences. These cases pin that down.

import { describe, expect, test } from 'vitest'
import { extract_source } from 'example-bug-fix-benchmark'

describe('extract_source', () => {
  test('returns plain JS unchanged (trimmed)', () => {
    const raw = 'export const x = () => 1\n'
    expect(extract_source(raw)).toBe('export const x = () => 1')
  })

  test('unwraps a whole-response fenced block with a language tag', () => {
    const raw = '```javascript\nexport const x = () => 1\n```'
    expect(extract_source(raw)).toBe('export const x = () => 1')
  })

  test('unwraps a whole-response fenced block without a language tag', () => {
    const raw = '```\nexport const x = () => 1\n```'
    expect(extract_source(raw)).toBe('export const x = () => 1')
  })

  test('extracts the code block when prose precedes it (the ensemble synth case)', () => {
    const raw = [
      'All three candidates are functionally identical.',
      'Candidate 3 is best — clean and follows CLAUDE.md.',
      '',
      '```javascript',
      'export const safe_divide = (n, d) => n / d',
      '```',
    ].join('\n')
    expect(extract_source(raw)).toBe('export const safe_divide = (n, d) => n / d')
  })

  test('extracts the code block when prose follows it', () => {
    const raw = [
      '```javascript',
      'export const x = () => 1',
      '```',
      '',
      'Hope this helps!',
    ].join('\n')
    expect(extract_source(raw)).toBe('export const x = () => 1')
  })

  test('prefers the last (substantial) fenced block when there are multiple', () => {
    const raw = [
      'First, here is the bug:',
      '```js',
      'export const broken = () => 0',
      '```',
      'And here is the fix:',
      '```js',
      'export const fixed = () => 1',
      '```',
    ].join('\n')
    expect(extract_source(raw)).toBe('export const fixed = () => 1')
  })

  test('falls back to prose-stripping when response starts with commentary and code is not fenced', () => {
    const raw = [
      'The fix is straightforward — just swap the operands.',
      '',
      'export const divide = (n, d) => n / d',
    ].join('\n')
    expect(extract_source(raw)).toBe('export const divide = (n, d) => n / d')
  })

  test('returns the trimmed raw string when nothing looks like code', () => {
    const raw = '  I have no idea how to fix this.  '
    expect(extract_source(raw)).toBe('I have no idea how to fix this.')
  })

  test('handles a fenced block with an inline snippet earlier in prose', () => {
    const raw = [
      'The `value` variable is undefined.',
      '',
      '```javascript',
      'export const initial = (name) => name ? name[0].toUpperCase() : "?"',
      '```',
    ].join('\n')
    expect(extract_source(raw)).toBe(
      'export const initial = (name) => name ? name[0].toUpperCase() : "?"'
    )
  })
})
