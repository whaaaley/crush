import { describe, expect, it } from 'vite-plus/test'
import { kindsOf, mutantsOf } from './mutators.testing.ts'

describe('kinds', () => {
  it('a using declaration is switched by its resource', { meta: { steps: 1815 } }, () => {
    expect(kindsOf('Disposal', 'const f = () => { using r = open() }')).toEqual(['disposal'])
  })
})

describe('mutants', () => {
  it('a using declaration becomes const', { meta: { steps: 983 } }, () => {
    expect(mutantsOf('Disposal', 'using r = open()')).toEqual(['const r = open()'])
  })

  it('an await using declaration becomes const', { meta: { steps: 1523 } }, () => {
    expect(mutantsOf('Disposal', 'async () => { await using r = open() }')).toEqual(['async () => { const r = open() }'])
  })

  it('a using in a for...of head stays', { meta: { steps: 1889 } }, () => {
    expect(mutantsOf('Disposal', 'for (using r of rs) f(r)')).toEqual([])
  })

  it('a const declaration has nothing to dispose', { meta: { steps: 774 } }, () => {
    expect(mutantsOf('Disposal', 'const r = 1')).toEqual([])
  })
})
