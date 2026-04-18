#!/usr/bin/env node
// tools/scaffold/app.ts
//
// Usage: pnpm scaffold:app <kebab-name>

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
    report_and_exit('fail', 'usage: pnpm scaffold:app <kebab-name>')
    return
  }
  assert_kebab_case(name)

  const target_dir = join(REPO_ROOT, 'apps', name)
  await assert_not_exists(target_dir)

  const template_dir = get_template_dir('app-node')
  await copy_template(template_dir, target_dir, {
    __APP_NAME__: name,
    __APP_SCOPE__: '@app',
  })

  await add_tsconfig_reference(`apps/${name}`)

  report_and_exit('ok', `created apps/${name}`, [
    `pnpm install`,
    `pnpm check`,
    `run it: pnpm --filter @app/${name} start`,
    `start implementing in apps/${name}/src/main.ts`,
  ])
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err)
  report_and_exit('fail', message)
})
