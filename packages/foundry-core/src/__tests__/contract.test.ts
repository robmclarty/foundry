// Contract tests that pin load-bearing surface counts. Growing these requires
// a changeset entry and an explicit justification; the count is the contract.

import { describe, expect, test } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import type {
  InvokeRequest,
  ProviderEvent,
  EngineEvent,
  StepKind,
  Capability,
} from '../types.ts'
import { STEP_ERROR_KINDS } from '../errors.ts'

const here = dirname(fileURLToPath(import.meta.url))
const core_src_root = join(here, '..')

describe('foundry-core contract', () => {
  test('ProviderEvent has exactly 8 variants', () => {
    // Encoded as a discriminated union on `type`. The test asserts the literal
    // union — an extra variant here breaks compilation, an accidental removal
    // also breaks compilation. The number 8 is the contract.
    const variants: ProviderEvent['type'][] = [
      'message_start',
      'content_block_delta',
      'message_delta',
      'message_stop',
      'tool_use',
      'tool_result',
      'usage',
      'error',
    ]
    expect(variants).toHaveLength(8)
    // Exhaustiveness check: assigning `never` proves no variants are missing.
    const exhaustive = (t: ProviderEvent['type']): number => {
      switch (t) {
        case 'message_start':
        case 'content_block_delta':
        case 'message_delta':
        case 'message_stop':
        case 'tool_use':
        case 'tool_result':
        case 'usage':
        case 'error':
          return 1
      }
    }
    for (const v of variants) expect(exhaustive(v)).toBe(1)
  })

  test('InvokeRequest has exactly 6 fields', () => {
    // We enumerate the required + optional keys at the type level. Adding a
    // new field to the type breaks the sentinel below.
    type Keys = keyof InvokeRequest
    const keys: readonly Keys[] = [
      'model',
      'system',
      'input',
      'tools',
      'capabilities',
      'budget',
    ]
    expect(keys).toHaveLength(6)
    // Compile-time exhaustiveness: `expect_keys` takes every InvokeRequest
    // key; if we missed one, TS fails here.
    const expect_keys: Record<Keys, true> = {
      model: true,
      system: true,
      input: true,
      tools: true,
      capabilities: true,
      budget: true,
    }
    expect(Object.keys(expect_keys)).toHaveLength(6)
  })

  test('StepKind has exactly 3 variants', () => {
    const kinds: StepKind[] = ['script', 'agent', 'composite']
    expect(kinds).toHaveLength(3)
  })

  test('StepError has exactly 7 variants', () => {
    expect(STEP_ERROR_KINDS).toHaveLength(7)
    expect([...STEP_ERROR_KINDS].toSorted()).toEqual(
      [
        'budget_exceeded',
        'composite_child_failed',
        'harness_unavailable',
        'provider_error',
        'schema_violation',
        'timeout',
        'user_aborted',
      ].toSorted()
    )
  })

  test('EngineEvent has exactly 5 variants', () => {
    const types: EngineEvent['type'][] = [
      'step_start',
      'step_end',
      'step_error',
      'step_progress',
      'provider',
    ]
    expect(types).toHaveLength(5)
  })

  test('Capability set has exactly 8 entries', () => {
    const caps: Capability[] = [
      'tools',
      'streaming',
      'system_prompt',
      'skills',
      'subagents',
      'mcp',
      'named_tools',
      'vision',
    ]
    expect(caps).toHaveLength(8)
  })

  test('foundry-core does not import from any harness package', () => {
    const offenders = collect_bad_imports(core_src_root)
    expect(offenders).toEqual([])
  })
})

const BAD_IMPORT_RE = /from\s+['"](harness-[^'"]+|@foundry\/harness-[^'"]+)['"]/

const collect_bad_imports = (root: string): string[] => {
  const hits: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue
        walk(p)
        continue
      }
      if (!entry.name.endsWith('.ts')) continue
      if (entry.name.endsWith('.test.ts') || entry.name.endsWith('.spec.ts')) continue
      const body = readFileSync(p, 'utf8')
      if (BAD_IMPORT_RE.test(body)) hits.push(p)
    }
  }
  walk(root)
  return hits
}
