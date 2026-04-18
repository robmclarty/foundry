// Brand constructors validate shape. A raw string is not a HarnessName,
// ProviderName, or StepId without going through the constructor.

import { describe, expect, test } from 'vitest'
import {
  harness_name,
  provider_name,
  step_id,
  type HarnessName,
  type ProviderName,
  type StepId,
} from '.././brands.ts'

describe('branded names', () => {
  test('harness_name accepts valid names', () => {
    const h: HarnessName = harness_name('mock')
    expect(h).toBe('mock')
    expect(harness_name('claude-code')).toBe('claude-code')
    expect(harness_name('a1_b')).toBe('a1_b')
  })

  test('harness_name rejects empty and invalid shapes', () => {
    expect(() => harness_name('')).toThrow(/invalid/)
    expect(() => harness_name('1leading-digit')).toThrow(/invalid/)
    expect(() => harness_name('bad name')).toThrow(/invalid/)
  })

  test('provider_name validates the same pattern', () => {
    const p: ProviderName = provider_name('anthropic')
    expect(p).toBe('anthropic')
    expect(() => provider_name('')).toThrow(/invalid/)
    expect(() => provider_name('@weird')).toThrow(/invalid/)
  })

  test('step_id validates the same pattern', () => {
    const s: StepId = step_id('plan')
    expect(s).toBe('plan')
    expect(() => step_id('')).toThrow(/invalid/)
    expect(() => step_id('1bad')).toThrow(/invalid/)
  })

  test('raw strings are not assignable to branded positions (compile-time)', () => {
    // The following lines would fail typecheck if uncommented; this comment
    // block is the test. Enabling `@ts-expect-error` on the raw assignment
    // proves typecheck rejects it.
    // @ts-expect-error: raw string is not assignable to HarnessName.
    const bad: HarnessName = 'raw-string'
    void bad
  })
})
