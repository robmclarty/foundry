// Schema validation surfaces a SchemaViolation Result, not a thrown
// exception. The error carries the schema name plus the caller's step id
// and phase.

import { describe, expect, test } from 'vitest'
import { z } from 'zod'
import { any_schema, infer_schema, validate_input, validate_output } from '.././schema.ts'

describe('Schema', () => {
  test('infer_schema passes valid values through', () => {
    const s = infer_schema('user', z.object({ id: z.string() }))
    const r = s.parse({ id: 'abc' })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.id).toBe('abc')
  })

  test('infer_schema returns a SchemaViolation on invalid input', () => {
    const s = infer_schema('user', z.object({ id: z.string() }))
    const r = s.parse({ id: 42 })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('schema_violation')
      if (r.error.kind === 'schema_violation') {
        expect(r.error.schema_name).toBe('user')
        expect(r.error.issues.length).toBeGreaterThan(0)
      }
    }
  })

  test('validate_input stamps the step id and input_validation phase', () => {
    const s = infer_schema('n', z.number())
    const r = validate_input(s, 'not-a-number', 'parse_step')
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'schema_violation') {
      expect(r.error.step_id).toBe('parse_step')
      expect(r.error.phase).toBe('input_validation')
    }
  })

  test('validate_output stamps the output_validation phase', () => {
    const s = infer_schema('n', z.number())
    const r = validate_output(s, 'not-a-number', 'produce_step')
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'schema_violation') {
      expect(r.error.phase).toBe('output_validation')
    }
  })

  test('any_schema passes anything through', () => {
    const s = any_schema('x')
    const r = s.parse({ arbitrary: true })
    expect(r.ok).toBe(true)
  })

  test('to_json_schema emits a Record with a title', () => {
    const s = infer_schema('n', z.number())
    const js = s.to_json_schema()
    expect(js['title']).toBe('n')
    expect(js['type']).toBe('number')
  })
})
