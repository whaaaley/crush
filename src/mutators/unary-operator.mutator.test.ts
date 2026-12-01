import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a sign swaps', { meta: { steps: 990 } }, () => {
    expect(mutantsOf('UnaryOperator', 'x = -a')).toEqual(['x = +a'])
  })

  it("a sign keeps its operand's parentheses", { meta: { steps: 1376 } }, () => {
    expect(mutantsOf('UnaryOperator', 'x = -(a + b)')).toEqual(['x = +(a + b)'])
  })

  it('a sign swap keeps a space where its operand starts with the same sign', { meta: { steps: 1179 } }, () => {
    expect(mutantsOf('UnaryOperator', 'x = -+a')).toEqual(['x = + +a', 'x = - -a'])
  })

  it('a logical not is no unary swap', { meta: { steps: 973 } }, () => {
    expect(mutantsOf('UnaryOperator', 'x = !a')).toEqual([])
  })
})
