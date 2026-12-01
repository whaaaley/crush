import { describe, expect, it } from 'vite-plus/test'
import { removalsOf, sitesOf } from './crush.testing.ts'
import { defaultValue } from './default-value.crush.ts'

describe('defaultValue', () => {
  it('drops a parameter default and a destructured default each', { meta: { steps: 4964 } }, () => {
    expect(removalsOf(defaultValue, 'const f = (a = 1, { b = 2 }: { b?: number }) => a + b\n')).toEqual(['default: const f = (a = 1, { b }: { b?: number }) => a + b\n', 'default: const f = (a, { b = 2 }: { b?: number }) => a + b\n'])
  })

  it('offers nothing for a parameter after an optional one, which TypeScript would refuse left required', { meta: { steps: 2569 } }, () => {
    expect(removalsOf(defaultValue, 'const f = (a?: number, b = 1) => b\n')).toEqual([])
  })

  it('offers nothing for a constructor property after an optional one', { meta: { steps: 3212 } }, () => {
    expect(removalsOf(defaultValue, 'class C {\n  constructor(a?: number, private b = 1) {}\n}\n')).toEqual([])
  })

  it('forces no side of the decision, as a dropped default only stops filling a missing value', { meta: { steps: 2106 } }, () => {
    expect(sitesOf(defaultValue, 'const f = (a = 1) => a\n').map(({ forced }) => forced)).toEqual([false])
  })
})
