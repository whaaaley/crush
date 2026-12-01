import { describe as group, expect, it } from 'vite-plus/test'
import { negate } from './unary-operator.ts'

group("negations", () => {
  it('a number is negated', async () => {
    expect(await (negate)(...([2] as const))).toEqual(-2)
  })

  it('zero negates to negative zero', async () => {
    expect(await (negate)(...([0] as const))).toEqual(-0)
  })

  it('a negative number negates to positive', async () => {
    expect(await (negate)(...([-2] as const))).toEqual(2)
  })
})
