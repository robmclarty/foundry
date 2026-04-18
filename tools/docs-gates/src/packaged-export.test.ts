// packaged-export check: verify every publishable package survives the
// `pnpm pack` → fresh-install → `import()` round trip. Exercises the
// alpha spec's criterion §11/19: unpacked tarballs must import cleanly
// from a node_modules/ the consumer just minted.
//
// For each of the four publishable packages:
//   1. Run `pnpm pack --pack-destination <tmp>` across the workspace.
//   2. Build an isolated consumer directory whose `package.json`
//      references the packed tarballs via `file:` specifiers.
//   3. Run `npm install --no-package-lock --ignore-scripts`.
//   4. Run `node --experimental-strip-types -e "import('<pkg>')"` and
//      assert the process exited 0 and reported a non-empty export map.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, test, beforeAll } from 'vitest'

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..')

const PUBLISHABLE = [
  { name: 'foundry-core', tarball_prefix: 'foundry-core' },
  { name: 'harness-mock', tarball_prefix: 'harness-mock' },
  { name: 'harness-claude-code', tarball_prefix: 'harness-claude-code' },
  { name: 'workflows-standard', tarball_prefix: 'workflows-standard' },
] as const

const resolve_tarball = (pack_dir: string, prefix: string): string => {
  const entries = readdirSync(pack_dir)
  const match = entries.find(
    (e) => e.startsWith(`${prefix}-`) && e.endsWith('.tgz')
  )
  if (!match) {
    throw new Error(
      `packaged-export: no tarball matched ${prefix}-*.tgz inside ${pack_dir}; ` +
        `found: ${entries.join(', ')}`
    )
  }
  return path.join(pack_dir, match)
}

let pack_dir: string
let consumer_dir: string

beforeAll(() => {
  pack_dir = mkdtempSync(path.join(tmpdir(), 'foundry-packcheck-'))
  consumer_dir = mkdtempSync(path.join(tmpdir(), 'foundry-consumer-'))

  // Pack every workspace package. `--pack-destination` collects the
  // tarballs in one directory for easy lookup.
  execFileSync('pnpm', ['-r', 'pack', '--pack-destination', pack_dir], {
    cwd: REPO_ROOT,
    stdio: 'pipe',
  })

  // Resolve concrete tarball paths and build the consumer's package.json.
  const deps: Record<string, string> = {}
  for (const { name, tarball_prefix } of PUBLISHABLE) {
    deps[name] = `file:${resolve_tarball(pack_dir, tarball_prefix)}`
  }
  writeFileSync(
    path.join(consumer_dir, 'package.json'),
    JSON.stringify(
      {
        name: 'foundry-packaged-export-consumer',
        version: '0.0.0',
        private: true,
        type: 'module',
        dependencies: deps,
      },
      null,
      2
    )
  )

  // Fresh install of the four tarballs plus transitive deps from npm.
  execFileSync(
    'npm',
    ['install', '--no-package-lock', '--ignore-scripts', '--silent'],
    {
      cwd: consumer_dir,
      stdio: 'pipe',
      env: {
        ...process.env,
        NPM_CONFIG_AUDIT: 'false',
        NPM_CONFIG_FUND: 'false',
      },
    }
  )
}, 300_000)

describe('packaged-export check', () => {
  for (const { name } of PUBLISHABLE) {
    test(`imports '${name}' from a fresh node_modules and sees a non-empty export map`, () => {
      // Import via a plain Node runtime — the packed tarballs carry
      // compiled JS and `.d.ts` files, so no TS loader is needed and
      // consumers see exactly what gets published to npm.
      const script = `import('${name}').then((m) => { const keys = Object.keys(m); if (keys.length === 0) { process.stderr.write('empty export'); process.exit(1); } process.stdout.write('ok:' + keys.length); }).catch((e) => { process.stderr.write('import failed: ' + (e && e.message ? e.message : e)); process.exit(2); });`
      const stdout = execFileSync(
        'node',
        ['-e', script],
        {
          cwd: consumer_dir,
          stdio: 'pipe',
          encoding: 'utf8',
        }
      )
      expect(stdout.startsWith('ok:')).toBe(true)
    })
  }

  test('consumer node_modules contains one directory per publishable package', () => {
    for (const { name } of PUBLISHABLE) {
      const installed_at = path.join(consumer_dir, 'node_modules', name)
      expect(existsSync(installed_at)).toBe(true)
    }
  })
})
