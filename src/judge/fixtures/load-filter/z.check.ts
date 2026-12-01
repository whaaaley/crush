import { expect, it } from 'vite-plus/test'
import { isKept } from './kept.ts'

it('answers for any number', () => {
  expect(typeof isKept(5)).toBe('boolean')
})
