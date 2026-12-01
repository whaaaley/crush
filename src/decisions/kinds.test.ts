import { describe, expect, it } from 'vite-plus/test'
import { kinds } from './kinds.ts'

describe('kinds', () => {
  it('lists every decision kind once, each read from ESLint or by crush', { meta: { steps: 0 } }, () => {
    const names = kinds.map(({ kind }) => kind)
    expect([new Set(names).size === names.length, kinds.every(({ source }) => source === 'eslint' || source === 'crush')]).toEqual([true, true])
  })
})
