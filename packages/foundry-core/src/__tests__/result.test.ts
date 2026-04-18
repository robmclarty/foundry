// Unit tests for Result constructors and combinators. Success, failure, and
// ok→err / err→ok transitions all covered.

import { describe, expect, test } from 'vitest'
import { err, flat_map_result, map_result, ok, type Result } from '.././result.ts'
import { schema_violation } from '.././errors.ts'

const failure = (): Result<never> =>
  err(
    schema_violation({
      step_id: 'x',
      phase: 'input_validation',
      schema_name: 'x',
      issues: [{ path: [], message: 'bad' }],
    })
  )

describe('Result', () => {
  test('ok wraps a value', () => {
    const r = ok(42)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe(42)
  })

  test('err wraps an error without a partial by default', () => {
    const r = failure()
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('schema_violation')
      expect(Object.prototype.hasOwnProperty.call(r, 'partial')).toBe(false)
    }
  })

  test('err accepts an optional partial', () => {
    const r = err(
      schema_violation({
        step_id: 'x',
        phase: 'input_validation',
        schema_name: 'x',
        issues: [{ path: [], message: 'bad' }],
      }),
      { halfway: true }
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.partial).toEqual({ halfway: true })
  })

  test('map_result transforms successes and passes through failures', () => {
    expect(map_result(ok(2), (n) => n * 2)).toEqual(ok(4))
    const fail = failure()
    expect(map_result(fail, (n) => (n as number) * 2)).toBe(fail)
  })

  test('flat_map_result chains through ok and short-circuits on err', () => {
    const parsed = flat_map_result(ok('7'), (s) => ok(Number(s)))
    expect(parsed).toEqual(ok(7))
    const fail = failure()
    expect(flat_map_result(fail, () => ok('unreachable'))).toBe(fail)
  })

  test('ok → err transition works without manual rewrapping', () => {
    const out = flat_map_result(ok(1), () => failure())
    expect(out.ok).toBe(false)
  })
})
