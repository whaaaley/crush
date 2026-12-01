import { expect, it } from 'vite-plus/test'
import { tally } from './hooks.ts'

let runs = 0

it('passes only its first run', () => {
  runs += 1
  expect(tally(runs)).toBe(2)
})
