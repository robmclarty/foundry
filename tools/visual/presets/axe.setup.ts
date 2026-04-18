// Preset — copied into an app's tests/e2e/ directory by the
// add-visual-linting skill. Wraps Playwright's `test` with an axe builder
// so accessibility assertions are a single line in any e2e test.

import AxeBuilder from '@axe-core/playwright'
import { test as base, expect } from '@playwright/test'

type axe_fixtures = {
  readonly make_axe: () => AxeBuilder
}

export const test = base.extend<axe_fixtures>({
  make_axe: async ({ page }, use) => {
    await use(() => new AxeBuilder({ page }))
  },
})

export { expect }
