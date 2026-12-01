import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a boolean literal flips', { meta: { steps: 776 } }, () => {
    expect(mutantsOf('BooleanLiteral', 'x = true')).toEqual(['x = false'])
  })

  it('a not drops outside a fork test', { meta: { steps: 1004 } }, () => {
    expect(mutantsOf('BooleanLiteral', 'x = !a')).toEqual(['x = a'])
  })

  it("a dropped not keeps its operand's parentheses", { meta: { steps: 1825 } }, () => {
    expect(mutantsOf('BooleanLiteral', 'x = c && !(a || b)')).toEqual(['x = c && (a || b)'])
  })

  it("a not inside a fork test is the fork pass's", { meta: { steps: 1294 } }, () => {
    expect(mutantsOf('BooleanLiteral', 'if (!a) f()')).toEqual([])
  })

  it('a number literal is no boolean', { meta: { steps: 764 } }, () => {
    expect(mutantsOf('BooleanLiteral', 'x = 1')).toEqual([])
  })

  it('false flips to true', { meta: { steps: 776 } }, () => {
    expect(mutantsOf('BooleanLiteral', 'x = false')).toEqual(['x = true'])
  })

  it('a sign is no logical not', { meta: { steps: 982 } }, () => {
    expect(mutantsOf('BooleanLiteral', 'x = -a')).toEqual([])
  })
})
