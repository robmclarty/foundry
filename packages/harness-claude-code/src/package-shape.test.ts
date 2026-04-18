// Lock the package's runtime dependency surface. The Claude Code harness
// is allowed exactly one runtime dep — `foundry-core`. Any additional
// runtime dependency (an HTTP client, a SDK, a schema library) would
// defeat the whole point of shelling out to the CLI, so this test is the
// guard rail: adding one to `package.json` without a deliberate decision
// fails CI.

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

// ast-grep-ignore-next-line no-untyped-json-parse
const PACKAGE_JSON = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')
) as {
  name: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

const ALLOWED_RUNTIME_DEPS: ReadonlySet<string> = new Set(['foundry-core'])

describe('package shape', () => {
  test('the package is named harness-claude-code', () => {
    expect(PACKAGE_JSON.name).toBe('harness-claude-code')
  })

  test('runtime dependencies are limited to the allow-list', () => {
    const names = Object.keys(PACKAGE_JSON.dependencies ?? {})
    for (const name of names) {
      expect(ALLOWED_RUNTIME_DEPS.has(name)).toBe(true)
    }
    expect(names).toContain('foundry-core')
  })

  test('no Anthropic SDK, HTTP client, or schema library in runtime deps', () => {
    const names = Object.keys(PACKAGE_JSON.dependencies ?? {})
    const banned = ['@anthropic-ai/sdk', 'axios', 'got', 'node-fetch', 'undici', 'zod']
    for (const b of banned) {
      expect(names).not.toContain(b)
    }
  })
})
