import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('an expression arrow returns undefined', { meta: { steps: 1165 } }, () => {
    expect(mutantsOf('ArrowFunction', 'f = (x) => x')).toEqual(['f = (x) => undefined'])
  })

  it('a per-item callback is left to the callback crush', { meta: { steps: 1512 } }, () => {
    expect(mutantsOf('ArrowFunction', 'xs.filter((x) => x)')).toEqual([])
  })

  it('a computed method callback still returns undefined', { meta: { steps: 1558 } }, () => {
    expect(mutantsOf('ArrowFunction', 'xs[filter]((x) => x)')).toEqual(['xs[filter]((x) => undefined)'])
  })

  it('an arrow already returning undefined has no mutant, as Stryker gives none', { meta: { steps: 992 } }, () => {
    expect(mutantsOf('ArrowFunction', 'f = () => undefined')).toEqual([])
  })

  it("a braced arrow is the block mutator's", { meta: { steps: 1506 } }, () => {
    expect(mutantsOf('ArrowFunction', 'f = (x) => { return x }')).toEqual([])
  })
})
