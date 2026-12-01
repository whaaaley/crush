import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a compound xor swaps', { meta: { steps: 853 } }, () => {
    expect(mutantsOf('BitwiseOperator', 'x ^= b')).toEqual(['x &= b'])
  })

  it('arithmetic has no bitwise swap', { meta: { steps: 1222 } }, () => {
    expect(mutantsOf('BitwiseOperator', 'x = a + b')).toEqual([])
  })

  it('preserves the grouped operand of a shift swap', { meta: { steps: 2395 } }, () => {
    expect(mutantsOf('BitwiseOperator', 'const f = (a, b, c) => (a | b) << c')).toContain('const f = (a, b, c) => (a | b) >> c')
  })
})
