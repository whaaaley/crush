import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a call throws', { meta: { steps: 720 } }, () => {
    expect(mutantsOf('ThrownCall', 'f()')).toEqual(["(() => { throw new Error('thrown by crush') })()"])
  })

  it('a call in a fork side is left to force-fork, a call in its test throws', { meta: { steps: 1319 } }, () => {
    expect(mutantsOf('ThrownCall', 'if (f()) g()')).toEqual(["if ((() => { throw new Error('thrown by crush') })()) g()"])
  })

  it('a call in a loop body is left to loop-once', { meta: { steps: 1910 } }, () => {
    expect(mutantsOf('ThrownCall', 'for (const x of xs) f(x)')).toEqual([])
  })

  it('a call in a for...in body is left to loop-once', { meta: { steps: 1901 } }, () => {
    expect(mutantsOf('ThrownCall', 'for (const k in o) f(k)')).toEqual([])
  })
})
