import { expect, it } from 'vite-plus/test'
import { isKept } from './kept.ts'

it('loads the lists before the test that reads them', () => {
  expect(typeof isKept(2)).toBe('boolean')
})
