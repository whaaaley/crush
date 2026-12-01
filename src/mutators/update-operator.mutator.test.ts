import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a postfix increment swaps', { meta: { steps: 676 } }, () => {
    expect(mutantsOf('UpdateOperator', 'i++')).toEqual(['i--'])
  })

  it('a prefix decrement swaps', { meta: { steps: 676 } }, () => {
    expect(mutantsOf('UpdateOperator', '--i')).toEqual(['++i'])
  })

  it("a postfix update keeps its operand's parentheses", { meta: { steps: 1301 } }, () => {
    expect(mutantsOf('UpdateOperator', '(o.a as number)++')).toEqual(['(o.a as number)--'])
  })

  it("a prefix update keeps its operand's parentheses", { meta: { steps: 967 } }, () => {
    expect(mutantsOf('UpdateOperator', '++(o.a)')).toEqual(['--(o.a)'])
  })

  it('a for loop counter is left to loop-once', { meta: { steps: 1331 } }, () => {
    expect(mutantsOf('UpdateOperator', 'for (;; i++) f()')).toEqual([])
  })
})
