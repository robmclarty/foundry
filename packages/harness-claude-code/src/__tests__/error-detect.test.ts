// Unit tests for CLI error-signature detection.

import { describe, expect, test } from 'vitest'

import {
  AUTH_FAILURE_SIGNATURES,
  MISSING_CLI_MESSAGE,
  NOT_LOGGED_IN_MESSAGE,
  is_auth_failure,
  is_missing_cli,
} from '.././error-detect.ts'

describe('is_auth_failure', () => {
  test.each(AUTH_FAILURE_SIGNATURES)('matches signature "%s"', (sig) => {
    expect(is_auth_failure(sig)).toBe(true)
    expect(is_auth_failure(`Error: ${sig.toUpperCase()} please run claude /login`)).toBe(true)
  })

  test('ignores unrelated stderr lines', () => {
    expect(is_auth_failure('random unrelated stderr message')).toBe(false)
    expect(is_auth_failure('')).toBe(false)
  })
})

describe('is_missing_cli', () => {
  test('matches Node ENOENT error objects', () => {
    const err = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' })
    expect(is_missing_cli(err)).toBe(true)
  })

  test('matches ENOENT-shaped plain objects', () => {
    expect(is_missing_cli({ code: 'ENOENT' })).toBe(true)
  })

  test('matches plain strings containing ENOENT', () => {
    expect(is_missing_cli('spawn ENOENT')).toBe(true)
  })

  test('returns false for unrelated errors', () => {
    expect(is_missing_cli(new Error('some other issue'))).toBe(false)
    expect(is_missing_cli('random message')).toBe(false)
    expect(is_missing_cli(undefined)).toBe(false)
  })
})

describe('friendly recovery messages', () => {
  test('MISSING_CLI_MESSAGE names the CLI and points at /login', () => {
    expect(MISSING_CLI_MESSAGE).toContain('Claude Code CLI not found')
    expect(MISSING_CLI_MESSAGE).toContain('claude /login')
  })

  test('NOT_LOGGED_IN_MESSAGE names the CLI and instructs the user to log in', () => {
    expect(NOT_LOGGED_IN_MESSAGE).toContain('Claude Code CLI is not logged in')
    expect(NOT_LOGGED_IN_MESSAGE).toContain('claude /login')
  })
})
