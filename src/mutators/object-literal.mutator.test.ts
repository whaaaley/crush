import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('an object literal empties', { meta: { steps: 1252 } }, () => {
    expect(mutantsOf('ObjectLiteral', 'x = { a: 1 }')).toEqual(['x = {}'])
  })

  it('an empty object literal stays', { meta: { steps: 766 } }, () => {
    expect(mutantsOf('ObjectLiteral', 'x = {}')).toEqual([])
  })
})
