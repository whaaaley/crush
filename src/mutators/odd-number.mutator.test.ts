import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a number parse answers NaN', { meta: { steps: 1195 } }, () => {
    expect(mutantsOf('OddNumber', 'x = Number(a)')).toEqual(['x = NaN'])
  })

  it('a Math method answers NaN', { meta: { steps: 1473 } }, () => {
    expect(mutantsOf('OddNumber', 'x = Math.max(a)')).toEqual(['x = NaN'])
  })

  it("a parse in a fork test is the fork pass's", { meta: { steps: 1492 } }, () => {
    expect(mutantsOf('OddNumber', 'if (Number(a)) f()')).toEqual([])
  })

  it('a call of another name is no number parse', { meta: { steps: 1175 } }, () => {
    expect(mutantsOf('OddNumber', 'x = f(a)')).toEqual([])
  })

  it('a computed Math member is no Math method', { meta: { steps: 1486 } }, () => {
    expect(mutantsOf('OddNumber', 'x = Math[k](a)')).toEqual([])
  })
})
