import { describe, expect, it } from 'vite-plus/test'
import { callback } from './callback.crush.ts'
import { removalsOf } from './crush.testing.ts'

describe('callback', () => {
  it('forces a deciding callback to answer true or false', { meta: { steps: 4205 } }, () => {
    expect(removalsOf(callback, 'const f = (a: number[]) => a.filter((n) => n > 1)\n')).toEqual(['false: const f = (a: number[]) => a.filter((n) => true)\n', 'true: const f = (a: number[]) => a.filter((n) => false)\n'])
  })

  it('offers nothing for an async callback, whose promise every deciding method reads as true', { meta: { steps: 4162 } }, () => {
    expect(removalsOf(callback, 'const f = (a: number[]) => a.filter(async (n) => n > 1)\n')).toEqual([])
  })

  it('forces a braced callback to return true or false', { meta: { steps: 4022 } }, () => {
    expect(removalsOf(callback, 'const f = (xs: boolean[]) => xs.some((x) => { return x })\n')).toEqual([
      'false: const f = (xs: boolean[]) => xs.some((x) => { return true })\n',
      'true: const f = (xs: boolean[]) => xs.some((x) => { return false })\n',
    ])
  })

  it('offers nothing for a map callback, which decides nothing per item', { meta: { steps: 3446 } }, () => {
    expect(removalsOf(callback, 'const f = (xs: number[]) => xs.map((x) => x)\n')).toEqual([])
  })
})
