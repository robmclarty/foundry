// Proves the README's Quick start example compiles and runs end-to-end.
//
// Two assertions hold the contract together:
//   (1) The workflow below, whose source is a near-verbatim copy of the
//       README's ```ts fence, executes cleanly against a stubbed SpawnFn.
//       Because this file is part of the package's TypeScript build,
//       `pnpm -F harness-claude-code typecheck` fails if the example uses
//       symbols the public exports no longer provide.
//   (2) A drift check reads README.md, extracts the Quick start fence,
//       and asserts every load-bearing line from the example appears in
//       the fence. If the README ever diverges from what the code
//       supports, the test fails.

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import {
  agent,
  make_context,
  run,
  sequence,
  step,
  type EngineEvent,
  type Step,
} from 'foundry-core'

import { make_claude_code_harness, CLAUDE_CODE_HARNESS_NAME } from '../index.ts'
import { make_fake_spawn } from '../test-helpers.ts'

const here = dirname(fileURLToPath(import.meta.url))

// Build the workflow exactly as the README's Quick start does. Kept in a
// factory so the test can run it against a stubbed harness without
// duplicating construction.
const build_quickstart = (): Step<string, string> => {
  const prepare = step<string, string>('prepare', async (raw) => raw.trim())

  const summarize = agent<string, string>({
    id: 'summarize',
    harness: CLAUDE_CODE_HARNESS_NAME,
    model: 'claude-haiku-4-5-20251001',
    system: 'Summarize the user input in one sentence.',
  })

  const stamp = step<string, string>('stamp', async (summary) => `SUMMARY: ${summary}`)

  const children: readonly Step<unknown, unknown>[] = [
    prepare as Step<unknown, unknown>,
    summarize as Step<unknown, unknown>,
    stamp as Step<unknown, unknown>,
  ]
  return sequence<string, string>('quickstart', children)
}

describe('README Quick start', () => {
  test('script -> agent -> script workflow runs against a stubbed subprocess', async () => {
    const fake = make_fake_spawn({
      stdout_chunks: [
        '{"type":"system","subtype":"init"}\n',
        '{"type":"assistant","message":{"content":[{"type":"text","text":"Hello."}]}}\n',
        '{"type":"result","subtype":"end_turn","result":"Hello.","usage":{"input_tokens":3,"output_tokens":3}}\n',
      ],
    })
    const harness = make_claude_code_harness({ spawn_fn: fake.spawn })
    const events: EngineEvent[] = []
    const ctx = make_context({
      harnesses: [harness],
      emit: (e) => events.push(e),
    })

    const result = await run(build_quickstart(), '  hello world  ', ctx)

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value).toBe('SUMMARY: Hello.')
    // At least one provider event reached the subscriber — confirms the
    // agent actually ran, not just the two scripts.
    expect(events.some((e) => e.type === 'provider')).toBe(true)
    // SpawnFn was invoked exactly once for the one agent in the sequence.
    expect(fake.calls).toHaveLength(1)
  })

  test('README.md Quick start fence matches the executed example', () => {
    const readme = readFileSync(join(here, '..', '..', 'README.md'), 'utf8')
    const fence = extract_quickstart_fence(readme)

    // Every load-bearing token from the workflow above must appear in the
    // fence. If the README ever drifts — wrong combinator, missing step,
    // wrong symbol — one of these fails.
    const must_contain = [
      "from 'foundry-core'",
      "from 'harness-claude-code'",
      'make_claude_code_harness',
      'CLAUDE_CODE_HARNESS_NAME',
      "step<string, string>('prepare'",
      'agent<string, string>({',
      "harness: CLAUDE_CODE_HARNESS_NAME",
      'model:',
      "step<string, string>('stamp'",
      "sequence<string, string>('quickstart'",
      'make_context({ harnesses: [harness]',
      'await run(workflow,',
    ]
    for (const needle of must_contain) {
      expect(fence, `README Quick start should contain: ${needle}`).toContain(needle)
    }
    // Guard against re-introducing the failing patterns the reviewer flagged.
    expect(fence, 'README must not use the non-existent .then() combinator').not.toContain(
      '.then('
    )
    expect(
      fence,
      "README must not import 'script' — foundry-core exports 'step', not 'script'"
    ).not.toMatch(/\bscript\s*[,\s}]/)
  })
})

const extract_quickstart_fence = (readme: string): string => {
  const heading = '## Quick start'
  const heading_at = readme.indexOf(heading)
  if (heading_at < 0) throw new Error('README is missing a "## Quick start" heading')
  const after_heading = readme.slice(heading_at)
  const open = after_heading.indexOf('```ts\n')
  if (open < 0) throw new Error('No ```ts fence found under Quick start')
  const body = after_heading.slice(open + '```ts\n'.length)
  const close = body.indexOf('\n```')
  if (close < 0) throw new Error('Unterminated code fence under Quick start')
  return body.slice(0, close)
}
