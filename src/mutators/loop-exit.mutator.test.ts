import { describe, expect, it } from 'vite-plus/test'
import { kindsOf, mutantsOf } from './mutators.testing.ts'

describe('kinds', () => {
  it('a replaced statement is switched as statements', { meta: { steps: 818 } }, () => {
    expect(kindsOf('LoopExit', 'for (;;) { break }')).toEqual(['statements'])
  })
})

describe('mutants', () => {
  it('a break leaves the function', { meta: { steps: 818 } }, () => {
    expect(mutantsOf('LoopExit', 'for (;;) { break }')).toEqual(['for (;;) { return }'])
  })

  it('a break with a semicolon keeps it', { meta: { steps: 818 } }, () => {
    expect(mutantsOf('LoopExit', 'for (;;) { break; }')).toEqual(['for (;;) { return; }'])
  })

  it('a labeled continue ends its loop', { meta: { steps: 1299 } }, () => {
    expect(mutantsOf('LoopExit', 'l: for (;;) { continue l }')).toEqual(['l: for (;;) { break l }'])
  })
})
