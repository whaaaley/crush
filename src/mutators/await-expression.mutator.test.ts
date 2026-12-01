import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('an awaited value is used unawaited', { meta: { steps: 911 } }, () => {
    expect(mutantsOf('AwaitExpression', 'async () => await p')).toEqual(['async () => p'])
  })

  it("an await in a fork test is the fork pass's", { meta: { steps: 1836 } }, () => {
    expect(mutantsOf('AwaitExpression', 'async () => { if (await p) f() }')).toEqual([])
  })
})
