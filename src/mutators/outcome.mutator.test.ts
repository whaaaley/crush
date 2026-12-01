import { describe, expect, it } from 'vite-plus/test'
import { falsyPattern } from './outcome.mutator.ts'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a returned value gives undefined instead', { meta: { steps: 1780 } }, () => {
    expect(mutantsOf('Outcome', 'const f = () => { return a + 1 }')).toEqual(['const f = () => { return undefined }'])
  })

  it('a falsy result gives true instead, since undefined reads as falsy to every caller testing it', { meta: { steps: 1381 } }, () => {
    expect(mutantsOf('Outcome', 'const f = () => { return 0 }')).toEqual(['const f = () => { return true }'])
  })

  it('changes a void result to true regardless of its operand', { meta: { steps: 2375 } }, () => {
    expect(mutantsOf('Outcome', 'const f = (a) => (a ? void 0 : void act())')).toEqual(['const f = (a) => (a ? true : void act())', 'const f = (a) => (a ? void 0 : true)'])
  })

  it('changes an undefined comma result to true', { meta: { steps: 1765 } }, () => {
    expect(mutantsOf('Outcome', 'const f = () => (act(), void 1)')).toEqual(['const f = () => (true)'])
  })

  it('changes an asserted void result to true', { meta: { steps: 1532 } }, () => {
    expect(mutantsOf('Outcome', 'const f = () => (void 0 as undefined)')).toEqual(['const f = () => (true)'])
  })

  it("each arm of a returned ternary is an outcome of its own, as is an arrow's expression body", { meta: { steps: 1862 } }, () => {
    expect(mutantsOf('Outcome', 'const f = (a) => (a ? b : null)')).toEqual(['const f = (a) => (a ? undefined : null)', 'const f = (a) => (a ? b : true)'])
  })

  it('a throw is dropped', { meta: { steps: 1769 } }, () => {
    expect(mutantsOf('Outcome', "const f = () => { throw new Error('x') }")).toEqual(['const f = () => {  }'])
  })

  it('reads false, null, undefined, 0 and each empty string as falsy literals, and no other text', { meta: { steps: 0 } }, () => {
    expect(['false', 'null', 'undefined', '0', "''", '""', '``', '1', "'a'", 'nullish'].map((text) => falsyPattern.test(text))).toEqual([true, true, true, true, true, true, true, false, false, false])
  })

  it('a bare return has no outcome to change', { meta: { steps: 1195 } }, () => {
    expect(mutantsOf('Outcome', 'const f = () => { return }')).toEqual([])
  })

  it('keeps a comma result grouped when an outcome replaces it', { meta: { steps: 2080 } }, () => {
    expect(mutantsOf('Outcome', 'const f = () => (s.push(1), a)')).toEqual(['const f = () => (undefined)'])
  })
})
