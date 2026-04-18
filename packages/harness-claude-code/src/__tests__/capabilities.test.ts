// Unit tests for the capability-to-CLI-flag translator and the capability
// mismatch detector.

import { describe, expect, test } from 'vitest'
import type { AgentExecutionConfig, Capability } from 'foundry-core'

import {
  CLAUDE_CODE_BUILTIN_TOOLS,
  CLAUDE_CODE_CAPABILITIES,
  build_claude_invocation,
  first_missing_capability,
} from '.././capabilities.ts'

const base: AgentExecutionConfig = {
  agent_id: 'a',
  model: 'claude-haiku-4-5-20251001',
  system: 'you summarize',
  input: 'hello',
}

describe('CLAUDE_CODE_CAPABILITIES', () => {
  test('declares exactly the seven supported capabilities', () => {
    expect([...CLAUDE_CODE_CAPABILITIES].toSorted()).toEqual(
      [
        'tools',
        'streaming',
        'system_prompt',
        'skills',
        'subagents',
        'mcp',
        'named_tools',
      ].toSorted()
    )
  })

  test('CLAUDE_CODE_BUILTIN_TOOLS names the three CLI-native tools', () => {
    expect([...CLAUDE_CODE_BUILTIN_TOOLS].toSorted()).toEqual(
      ['bash', 'text_editor', 'computer_use'].toSorted()
    )
  })
})

describe('build_claude_invocation', () => {
  test('always emits --print --output-format stream-json --verbose --model --append-system-prompt', () => {
    const inv = build_claude_invocation(base)

    expect(inv.argv).toEqual(
      expect.arrayContaining([
        '--print',
        '--output-format',
        'stream-json',
        '--verbose',
        '--model',
        'claude-haiku-4-5-20251001',
        '--append-system-prompt',
        'you summarize',
      ])
    )
    expect(inv.uses_stream_input).toBe(false)
  })

  test('includes --verbose (required by the CLI whenever --print pairs with --output-format stream-json)', () => {
    // Regression: omitting --verbose made the CLI exit synchronously with
    // "When using --print, --output-format=stream-json requires --verbose",
    // surfacing as a vague provider_error.
    const inv = build_claude_invocation(base)
    expect(inv.argv).toContain('--verbose')
  })

  test('forwards --skill for each declared skill', () => {
    const inv = build_claude_invocation({
      ...base,
      capabilities: { skills: ['game-dev', 'firecrawl'] },
    })

    const pairs = collect_pairs(inv.argv, '--skill')
    expect(pairs).toEqual(['game-dev', 'firecrawl'])
  })

  test('forwards --subagent for each declared subagent', () => {
    const inv = build_claude_invocation({
      ...base,
      capabilities: { subagents: ['tester'] },
    })

    const pairs = collect_pairs(inv.argv, '--subagent')
    expect(pairs).toEqual(['tester'])
  })

  test('forwards --mcp-config for each declared mcp server', () => {
    const inv = build_claude_invocation({
      ...base,
      capabilities: { mcp: ['./mcp.json'] },
    })

    const pairs = collect_pairs(inv.argv, '--mcp-config')
    expect(pairs).toEqual(['./mcp.json'])
  })

  test('forwards --allowed-tool for named tools without flipping stream-json input', () => {
    const inv = build_claude_invocation({
      ...base,
      capabilities: { named_tools: ['bash'] },
    })

    expect(collect_pairs(inv.argv, '--allowed-tool')).toContain('bash')
    expect(inv.uses_stream_input).toBe(false)
  })

  test('opts into --input-format stream-json when foundry-defined tools are present', () => {
    const inv = build_claude_invocation({
      ...base,
      tools: [
        {
          name: 'now',
          description: 'returns the current timestamp',
          input_schema: { type: 'object', required: [] },
          run: async () => ({ ok: true, value: 1 }),
        },
      ],
    })

    expect(inv.uses_stream_input).toBe(true)
    expect(inv.argv).toEqual(
      expect.arrayContaining(['--input-format', 'stream-json', '--allowed-tool', 'now'])
    )
  })

  test('maps model directly to --model', () => {
    const inv = build_claude_invocation({ ...base, model: 'claude-haiku-4-5-20251001' })

    expect(inv.argv).toEqual(expect.arrayContaining(['--model', 'claude-haiku-4-5-20251001']))
  })
})

describe('first_missing_capability', () => {
  test('returns undefined when every declared capability is supported', () => {
    const missing = first_missing_capability(
      { ...base, capabilities: { skills: ['x'] } },
      CLAUDE_CODE_CAPABILITIES
    )

    expect(missing).toBeUndefined()
  })

  test('names the first missing capability', () => {
    const narrowed: ReadonlySet<Capability> = new Set<Capability>([
      'streaming',
      'system_prompt',
    ])

    const missing = first_missing_capability(
      { ...base, capabilities: { skills: ['x'] } },
      narrowed
    )

    expect(missing).toBe('skills')
  })
})

const collect_pairs = (argv: readonly string[], flag: string): string[] => {
  const out: string[] = []
  for (let i = 0; i < argv.length - 1; i++) {
    const next = argv[i + 1]
    if (argv[i] === flag && next !== undefined) out.push(next)
  }
  return out
}
