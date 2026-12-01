import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a compound assignment drops its old value', { meta: { steps: 827 } }, () => {
    expect(mutantsOf('PlainAssignment', 'x += b')).toEqual(['x = b'])
  })

  it('a plain assignment has nothing to drop', { meta: { steps: 818 } }, () => {
    expect(mutantsOf('PlainAssignment', 'x = b')).toEqual([])
  })
})
