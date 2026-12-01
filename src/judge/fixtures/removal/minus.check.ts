import { expect, it } from 'vite-plus/test'
import { minusPattern } from './sign.ts'

it.each(['-'])('matches %s as a minus sign', (text) => {
  expect(minusPattern.test(text)).toBe(true)
})
