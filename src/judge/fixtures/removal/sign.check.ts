import { expect, it } from 'vite-plus/test'
import { sign, signPattern } from './sign.ts'

it('matches a sign character', () => {
  expect(signPattern.test('+')).toBe(true)
})

it('a positive number gives one', () => {
  expect(sign(1)).toBe(1)
})

it('zero gives zero', () => {
  expect(sign(0)).toBe(0)
})

it('three gives one', () => {
  expect(sign(3)).toBe(1)
})

it('checks nothing', () => {})

it('four gives one', { meta: { keeps: 'pins a second positive input' } }, () => {
  expect(sign(4)).toBe(1)
})
