import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf, spansOf } from './mutators.testing.ts'

describe('spans', () => {
  it('a call on an optional chain spine widens to the whole chain', { meta: { steps: 2037 } }, () => {
    expect(spansOf('UnboundCall', 'x = o?.s.m().x')).toEqual([[4, 14]])
  })
})

describe('mutants', () => {
  it('a method loses its receiver', { meta: { steps: 1140 } }, () => {
    expect(mutantsOf('UnboundCall', 'o.m(1)')).toEqual(['(0, o.m)(1)'])
  })

  it('a computed method keeps its receiver', { meta: { steps: 1163 } }, () => {
    expect(mutantsOf('UnboundCall', 'o[k](1)')).toEqual([])
  })

  it('a plain call has no receiver to lose', { meta: { steps: 852 } }, () => {
    expect(mutantsOf('UnboundCall', 'f(1)')).toEqual([])
  })
})
