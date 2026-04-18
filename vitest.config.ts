import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: [
      'apps/**/src/**/*.{test,spec}.ts',
      'packages/**/src/**/*.{test,spec}.ts',
      'examples/**/src/**/*.{test,spec}.ts',
      'examples/**/__tests__/**/*.{test,spec}.ts',
      'tools/**/*.{test,spec}.ts',
    ],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
    ],
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      include: [
        'apps/**/src/**/*.ts',
        'packages/**/src/**/*.ts',
        'examples/**/src/**/*.ts',
      ],
      exclude: [
        '**/*.test.ts',
        '**/*.spec.ts',
        '**/index.ts',
        '**/*.d.ts',
      ],
      thresholds: {
        lines: 70,
        functions: 70,
        branches: 70,
        statements: 70,
      },
    },
    pool: 'threads',
  },
})
