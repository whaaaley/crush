import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a comparison moves its boundary both ways', { meta: { steps: 1236 } }, () => {
    expect(mutantsOf('EqualityOperator', 'x = a < b')).toEqual(['x = a <= b', 'x = a >= b'])
  })

  it('arithmetic has no equality swap', { meta: { steps: 1182 } }, () => {
    expect(mutantsOf('EqualityOperator', 'x = a + b')).toEqual([])
  })
})
