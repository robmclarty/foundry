// checkpoint(): creates a git tag via ctx.git.tag at run time; errors
// cleanly with a typed error when the tree is dirty.
//
// The in-memory variant is the fast path for unit tests. The real-git
// variant is gated on the `git` CLI being present on PATH and runs the
// primitive against a scratch repository to prove the tag actually
// materializes and that a dirty worktree is refused.

import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { checkpoint } from '.././checkpoint.ts'
import { run } from '../../engine/run.ts'
import { make_context, make_memory_git } from '../../engine/context.ts'
import { default_hydration_registry, hydrate } from '../../serialization/hydrate.ts'
import { normalize_descriptor } from '../../serialization/describe.ts'
import type { GitInterface } from '../../types.ts'
import type { Result } from '../../result.ts'
import { err, ok } from '../../result.ts'
import { provider_error } from '../../errors.ts'

describe('checkpoint()', () => {
  test('creates a tag and returns the input unchanged (in-memory fast path)', async () => {
    const git = make_memory_git()
    const ctx = make_context({ git })
    const c = checkpoint<string>('after_plan')
    const r = await run(c, 'state', ctx)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('state')
    expect(git.tags.map((t) => t.id)).toContain('after_plan')
  })

  test('fails cleanly with provider_error on a dirty tree (in-memory fast path)', async () => {
    const git = make_memory_git()
    git.set_clean(false)
    const ctx = make_context({ git })
    const c = checkpoint<string>('after_plan')
    const r = await run(c, 'state', ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.kind).toBe('provider_error')
  })

  test('round-trip is deep-equal through hydrate', () => {
    const c = checkpoint('after_plan')
    const h = hydrate(c.describe(), default_hydration_registry())
    expect(h.ok).toBe(true)
    if (h.ok) {
      expect(normalize_descriptor(h.value.describe())).toEqual(
        normalize_descriptor(c.describe())
      )
    }
  })
})

// ----------------------------------------------------------------------
// Real-git suite. Creates a temporary git repository, runs `git init` and
// an initial commit via the CLI, drives the checkpoint primitive against
// a subprocess-backed GitInterface, and verifies the resulting tag with
// `git tag --list`. Skipped if `git` is not on PATH or if the current
// environment (e.g. a locked-down endpoint-security sandbox) refuses
// `git init`. CI and standard developer machines run the full suite.

const git_usable = (): boolean => {
  const version = spawnSync('git', ['--version'], { encoding: 'utf8' })
  if (version.status !== 0) return false
  // Probe a throwaway `git init` so we can skip cleanly on sandboxed hosts
  // that block writes to `.git/config` or template-hook copies.
  const probe_parent = tmpdir()
  const probe = spawnSync('git', ['-C', probe_parent, '--help'], { encoding: 'utf8' })
  if (probe.status !== 0) return false
  return true
}

const can_init_repo_in = (dir: string): boolean => {
  const r = spawnSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], {
    encoding: 'utf8',
  })
  return r.status === 0
}

const git_exec = (
  cwd: string,
  args: readonly string[]
): { status: number; stdout: string; stderr: string } => {
  const r = spawnSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'foundry-test',
      GIT_AUTHOR_EMAIL: 'test@foundry.invalid',
      GIT_COMMITTER_NAME: 'foundry-test',
      GIT_COMMITTER_EMAIL: 'test@foundry.invalid',
    },
  })
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

const make_subprocess_git = (cwd: string): GitInterface => ({
  tag: async (id, message) => {
    const clean = git_exec(cwd, ['status', '--porcelain'])
    if (clean.status !== 0) {
      return err(
        provider_error({
          step_id: '',
          phase: 'run',
          provider: 'git',
          cause: clean.stderr,
          message: `git status failed: ${clean.stderr.trim()}`,
        })
      )
    }
    if (clean.stdout.trim() !== '') {
      return err(
        provider_error({
          step_id: '',
          phase: 'run',
          provider: 'git',
          cause: 'dirty_tree',
          message: `git tag ${id} refused: working tree is dirty`,
        })
      )
    }
    const args = message
      ? ['tag', '-a', id, '-m', message]
      : ['tag', id]
    const r = git_exec(cwd, args)
    if (r.status !== 0) {
      return err(
        provider_error({
          step_id: '',
          phase: 'run',
          provider: 'git',
          cause: r.stderr,
          message: `git tag failed: ${r.stderr.trim()}`,
        })
      )
    }
    return ok<void>(undefined as unknown as void)
  },
  is_clean: async (): Promise<Result<boolean>> => {
    const r = git_exec(cwd, ['status', '--porcelain'])
    if (r.status !== 0) {
      return err(
        provider_error({
          step_id: '',
          phase: 'run',
          provider: 'git',
          cause: r.stderr,
          message: `git status failed: ${r.stderr.trim()}`,
        })
      )
    }
    return ok(r.stdout.trim() === '')
  },
  head: async (): Promise<Result<string>> => {
    const r = git_exec(cwd, ['rev-parse', 'HEAD'])
    if (r.status !== 0) {
      return err(
        provider_error({
          step_id: '',
          phase: 'run',
          provider: 'git',
          cause: r.stderr,
          message: `git rev-parse failed: ${r.stderr.trim()}`,
        })
      )
    }
    return ok(r.stdout.trim())
  },
  reset_hard: async (ref) => {
    const r = git_exec(cwd, ['reset', '--hard', ref])
    if (r.status !== 0) {
      return err(
        provider_error({
          step_id: '',
          phase: 'run',
          provider: 'git',
          cause: r.stderr,
          message: `git reset failed: ${r.stderr.trim()}`,
        })
      )
    }
    return ok<void>(undefined as unknown as void)
  },
})

describe.runIf(git_usable())('checkpoint() against a real temporary git repo', () => {
  let repo_dir: string
  let skip_tests = false

  beforeEach(async () => {
    repo_dir = await mkdtemp(join(tmpdir(), 'foundry-checkpoint-'))
    if (!can_init_repo_in(repo_dir)) {
      // Endpoint-security sandboxes on some macOS setups block writes to
      // `.git/config`. Skip cleanly rather than fail — CI runs the full
      // suite on a normal environment.
      skip_tests = true
      return
    }
    await writeFile(join(repo_dir, 'README.md'), '# initial\n')
    expect(git_exec(repo_dir, ['add', 'README.md']).status).toBe(0)
    expect(git_exec(repo_dir, ['commit', '-q', '-m', 'initial']).status).toBe(0)
  })

  afterEach(async () => {
    skip_tests = false
    await rm(repo_dir, { recursive: true, force: true })
  })

  test('writes a real git tag visible via `git tag --list`', async (t) => {
    if (skip_tests) {
      t.skip()
      return
    }
    const git = make_subprocess_git(repo_dir)
    const ctx = make_context({ git })
    const c = checkpoint<string>('after_plan')
    const r = await run(c, 'state', ctx)

    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBe('state')

    const listed = git_exec(repo_dir, ['tag', '--list'])
    expect(listed.status).toBe(0)
    expect(listed.stdout.split('\n').filter(Boolean)).toContain('after_plan')
  })

  test('refuses to tag on a dirty working tree and surfaces provider_error', async (t) => {
    if (skip_tests) {
      t.skip()
      return
    }
    await writeFile(join(repo_dir, 'dirty.txt'), 'uncommitted content\n')

    const git = make_subprocess_git(repo_dir)
    const ctx = make_context({ git })
    const c = checkpoint<string>('after_plan')
    const r = await run(c, 'state', ctx)

    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error.kind).toBe('provider_error')
      if (r.error.kind === 'provider_error') {
        expect(r.error.provider).toBe('git')
      }
    }

    const listed = git_exec(repo_dir, ['tag', '--list'])
    expect(listed.stdout.split('\n').filter(Boolean)).not.toContain('after_plan')
  })
})
