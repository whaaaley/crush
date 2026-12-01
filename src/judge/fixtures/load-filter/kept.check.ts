import { expect, it } from 'vite-plus/test'
import { isKept } from './kept.ts'

it('keeps each number but the one each list drops', () => {
  expect([1, 2, 4, 5, 7, 8, 10, 11].map(isKept)).toEqual([true, false, true, false, true, false, true, false])
})
