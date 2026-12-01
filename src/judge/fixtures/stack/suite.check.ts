import { afterAll, beforeAll, expect, it } from 'vite-plus/test'
import { depth, enter, label, leave } from './stack.ts'

beforeAll(() => {
  enter('suite')
})

afterAll(() => {
  leave('suite')
})

it('labels the one entry its suite opened as few', () => {
  expect(label(depth())).toBe('few')
})
