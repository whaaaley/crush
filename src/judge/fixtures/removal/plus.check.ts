import { beforeEach, expect, it } from 'vite-plus/test'
import { plusPattern } from './sign.ts'

let isPlus = false

beforeEach(() => {
  isPlus = plusPattern.test('+')
})

it('reads a plus sign in its hook', () => {
  expect(isPlus).toBe(true)
})

it('checks nothing beside the hook', () => {})
