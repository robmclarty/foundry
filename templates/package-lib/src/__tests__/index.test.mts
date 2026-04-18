// src/__tests__/index.test.ts
import { expect, test } from 'vitest'
import { placeholder } from '../index.mts'

test('placeholder', () => {
  expect(placeholder()).toBe('replace me')
})
