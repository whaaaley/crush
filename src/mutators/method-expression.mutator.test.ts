import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a dropped method leaves its object', { meta: { steps: 977 } }, () => {
    expect(mutantsOf('MethodExpression', 's.trim()')).toEqual(['s'])
  })

  it('a paired method swaps for its pair', { meta: { steps: 1450 } }, () => {
    expect(mutantsOf('MethodExpression', 'x = xs.some(f)')).toEqual(['x = xs.every(f)'])
  })

  it('a computed method stays', { meta: { steps: 997 } }, () => {
    expect(mutantsOf('MethodExpression', 'xs[k]()')).toEqual([])
  })
})
