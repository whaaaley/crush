import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a compound power becomes a compound product', { meta: { steps: 856 } }, () => {
    expect(mutantsOf('PowerOperator', 'x **= b')).toEqual(['x *= b'])
  })

  it('a product has no power swap', { meta: { steps: 1225 } }, () => {
    expect(mutantsOf('PowerOperator', 'x = a * b')).toEqual([])
  })

  it('preserves the grouped operand of a power swap', { meta: { steps: 2152 } }, () => {
    expect(mutantsOf('PowerOperator', 'const f = (a, b) => (a + 1) ** b')).toEqual(['const f = (a, b) => (a + 1) * b'])
  })
})
