import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a switch with no default gains one that throws', { meta: { steps: 1448 } }, () => {
    expect(mutantsOf('SwitchDefault', 'switch (x) { case 1: f() }')).toEqual(["switch (x) { case 1: f() default: throw new Error('no case matched') }"])
  })

  it('a switch with a default stays', { meta: { steps: 1228 } }, () => {
    expect(mutantsOf('SwitchDefault', 'switch (x) { default: f() }')).toEqual([])
  })

  it('a switch with a case and a default stays', { meta: { steps: 2210 } }, () => {
    expect(mutantsOf('SwitchDefault', 'switch (x) { case 1: f(); default: g() }')).toEqual([])
  })
})
