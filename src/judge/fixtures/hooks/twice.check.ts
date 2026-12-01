import { beforeAll, expect, it } from 'vite-plus/test'
import { shared } from './hooks.ts'

let isStarted = false

beforeAll(() => {
  if (isStarted) throw new Error('beforeAll twice')
  isStarted = true
  shared(9)
})

it('reaches shared code in its own body', () => {
  expect(shared(5) && !shared(1)).toBe(true)
})
