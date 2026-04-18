#!/usr/bin/env node
// tools/scaffold/package.ts
//
// Usage: pnpm scaffold:package <kebab-name>
//
// Creates packages/<n>/ from templates/package-lib/, wires the root tsconfig
// references, and prints next steps.

import { join } from 'node:path'
import {
  REPO_ROOT,
  add_tsconfig_reference,
  assert_kebab_case,
  assert_not_exists,
  copy_template,
  get_arg,
  get_template_dir,
  report_and_exit,
} from './shared.ts'

const main = async (): Promise<void> => {
  const name = get_arg(process.argv)
  if (name === undefined || name === '') {
    report_and_exit('fail', 'usage: pnpm scaffold:package <kebab-name>')
    return
  }
  assert_kebab_case(name)

  const target_dir = join(REPO_ROOT, 'packages', name)
  await assert_not_exists(target_dir)

  const template_dir = get_template_dir('package-lib')
  await copy_template(template_dir, target_dir, {
    __PACKAGE_NAME__: name,
    __PACKAGE_SCOPE__: '@app',
  })

  await add_tsconfig_reference(`packages/${name}`)

  report_and_exit('ok', `created packages/${name}`, [
    `pnpm install`,
    `pnpm check`,
    `start implementing in packages/${name}/src/index.ts`,
  ])
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err)
  report_and_exit('fail', message)
})
