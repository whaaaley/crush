import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a private brand check answers true', { meta: { steps: 2665 } }, () => {
    expect(mutantsOf('PrivateBrand', 'class A { #x; m(o) { return #x in o } }')).toEqual(['class A { #x; m(o) { return true } }'])
  })

  it("a private brand check in a fork test is the fork pass's", { meta: { steps: 3233 } }, () => {
    expect(mutantsOf('PrivateBrand', 'class A { #x; m(o) { if (#x in o) f() } }')).toEqual([])
  })

  it('an ordinary in is no brand check', { meta: { steps: 1196 } }, () => {
    expect(mutantsOf('PrivateBrand', 'x = a in o')).toEqual([])
  })
})
