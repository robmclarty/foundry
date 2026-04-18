import { defineConfig, mergeConfig, type ViteUserConfig } from 'vitest/config'

// Shared vitest config. Packages merge this with their own overrides:
//
//   import { defineConfig, mergeConfig } from 'vitest/config'
//   import base from '@repo/config/vitest/base'
//   export default mergeConfig(base, defineConfig({ test: { ... } }))

export const BASE_VITEST_CONFIG: ViteUserConfig = defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.spec.ts', '**/index.ts', '**/*.d.ts'],
    },
  },
})

export const merge_vitest_config = mergeConfig
