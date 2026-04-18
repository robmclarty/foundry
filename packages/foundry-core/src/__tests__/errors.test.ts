// Every StepError variant carries, at minimum, a step id and phase; some
// variants add required cause/context fields. These tests document the
// minimum surface each constructor demands.

import { describe, expect, test } from 'vitest'
import {
  budget_exceeded,
  composite_child_failed,
  harness_unavailable,
  provider_error,
  schema_violation,
  timeout,
  user_aborted,
  STEP_ERROR_KINDS,
} from '.././errors.ts'

describe('StepError variants', () => {
  test('budget_exceeded stamps kind and carries limit + used', () => {
    const e = budget_exceeded({
      step_id: 'x',
      phase: 'run',
      limit: { tokens: 100 },
      used: { tokens: 200 },
    })
    expect(e.kind).toBe('budget_exceeded')
    expect(e.step_id).toBe('x')
    expect(e.phase).toBe('run')
    expect(e.limit.tokens).toBe(100)
    expect(e.used.tokens).toBe(200)
  })

  test('harness_unavailable names the harness and reason', () => {
    const e = harness_unavailable({
      step_id: 'x',
      phase: 'harness_resolution',
      harness: 'mock',
      reason: 'not registered',
    })
    expect(e.kind).toBe('harness_unavailable')
    expect(e.harness).toBe('mock')
    expect(e.reason).toMatch(/not registered/)
  })

  test('schema_violation names the schema and lists issues', () => {
    const e = schema_violation({
      step_id: 'x',
      phase: 'input_validation',
      schema_name: 'user',
      issues: [{ path: ['id'], message: 'required' }],
    })
    expect(e.kind).toBe('schema_violation')
    expect(e.schema_name).toBe('user')
    expect(e.issues[0]?.message).toBe('required')
  })

  test('timeout records the elapsed budget', () => {
    const e = timeout({ step_id: 'x', phase: 'run', timeout_ms: 5000 })
    expect(e.kind).toBe('timeout')
    expect(e.timeout_ms).toBe(5000)
  })

  test('provider_error records a provider name, cause, and message', () => {
    const cause = new Error('boom')
    const e = provider_error({
      step_id: 'x',
      phase: 'run',
      provider: 'script',
      cause,
      message: 'boom',
    })
    expect(e.kind).toBe('provider_error')
    expect(e.provider).toBe('script')
    expect(e.message).toBe('boom')
    expect(e.cause).toBe(cause)
  })

  test('composite_child_failed nests the child error', () => {
    const inner = timeout({ step_id: 'y', phase: 'run', timeout_ms: 100 })
    const e = composite_child_failed({
      step_id: 'x',
      phase: 'run',
      child_id: 'y',
      cause: inner,
    })
    expect(e.kind).toBe('composite_child_failed')
    expect(e.child_id).toBe('y')
    expect(e.cause).toBe(inner)
  })

  test('user_aborted carries an optional reason', () => {
    const e = user_aborted({ step_id: 'x', phase: 'run', reason: 'cancelled' })
    expect(e.kind).toBe('user_aborted')
    expect(e.reason).toBe('cancelled')
  })

  test('STEP_ERROR_KINDS lists exactly 7 kinds, matching the union', () => {
    expect(STEP_ERROR_KINDS).toHaveLength(7)
  })
})
