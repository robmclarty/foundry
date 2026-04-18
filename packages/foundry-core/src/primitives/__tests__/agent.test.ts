// agent(): leaf factory + harness resolution at run time + capability checks.

import { describe, expect, test } from 'vitest'
import { agent } from '.././agent.ts'
import { run } from '../../engine/run.ts'
import { make_context } from '../../engine/context.ts'
import { harness_name } from '../../brands.ts'
import type { Capability, Harness, Tool } from '../../types.ts'
import { default_hydration_registry, hydrate } from '../../serialization/hydrate.ts'
import { normalize_descriptor } from '../../serialization/describe.ts'
import { ok } from '../../result.ts'

const inline_harness = (caps: Capability[] = ['tools', 'streaming', 'system_prompt']): Harness => ({
  name: harness_name('mock'),
  capabilities: new Set<Capability>(caps),
  execute: async (exec) => ok({ output: `echo: ${String(exec.input)}` }),
})

describe('agent()', () => {
  test('factory returns an agent-kind step that resolves its harness at run time', async () => {
    const a = agent<string, string>({
      id: 'echo',
      harness: harness_name('mock'),
      model: 'mock-small',
      system: 'echo',
    })
    expect(a.kind).toBe('agent')
    const ctx = make_context({ harnesses: [inline_harness()] })
    const r = await run(a, 'hi', ctx)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('echo: hi')
  })

  test('missing harness surfaces HarnessUnavailable', async () => {
    const a = agent({
      id: 'echo',
      harness: harness_name('not-registered'),
      model: 'x',
      system: 's',
    })
    const ctx = make_context({ harnesses: [] })
    const r = await run(a, 'hi', ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('harness_unavailable')
  })

  test('capability mismatch surfaces HarnessUnavailable naming the capability', async () => {
    const tool: Tool = {
      name: 't',
      description: '',
      input_schema: {},
      run: async () => ok(null),
    }
    const a = agent({
      id: 'uses_tools',
      harness: harness_name('mock'),
      model: 'x',
      system: 's',
      tools: [tool],
    })
    const ctx = make_context({
      harnesses: [inline_harness(['streaming'])],
    })
    const r = await run(a, 'hi', ctx)
    expect(r.ok).toBe(false)
    if (!r.ok && r.error.kind === 'harness_unavailable') {
      expect(r.error.reason).toMatch(/tools/)
    }
  })

  test('round-trip is deep-equal through hydrate', () => {
    const a = agent({
      id: 'rt',
      harness: harness_name('mock'),
      model: 'mock-small',
      system: 'do the thing',
    })
    const h = hydrate(a.describe(), default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(a.describe())
      )
    }
  })
})
