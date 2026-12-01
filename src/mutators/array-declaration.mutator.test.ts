import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('an array literal empties', { meta: { steps: 962 } }, () => {
    expect(mutantsOf('ArrayDeclaration', 'x = [1]')).toEqual(['x = []'])
  })

  it('an empty array literal gains an item', { meta: { steps: 793 } }, () => {
    expect(mutantsOf('ArrayDeclaration', 'x = []')).toEqual(['x = ["Stryker was here"]'])
  })

  it('new Array loses its arguments', { meta: { steps: 1191 } }, () => {
    expect(mutantsOf('ArrayDeclaration', 'x = new Array(3)')).toEqual(['x = new Array()'])
  })

  it('an empty Array call gains an empty list', { meta: { steps: 999 } }, () => {
    expect(mutantsOf('ArrayDeclaration', 'x = Array()')).toEqual(['x = Array([])'])
  })

  it('a call of another name builds no array', { meta: { steps: 987 } }, () => {
    expect(mutantsOf('ArrayDeclaration', 'x = Foo()')).toEqual([])
  })
})
