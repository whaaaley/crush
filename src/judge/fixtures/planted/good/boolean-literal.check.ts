import { describe as group, expect, it } from 'vite-plus/test'
import { always, negate } from './boolean-literal.ts'

group("negations", () => {
  it('true negates to false', async () => {
    expect(await (negate)(...([true] as const))).toEqual(false)
  })

  it('false negates to true', async () => {
    expect(await (negate)(...([false] as const))).toEqual(true)
  })
})

group("truths", () => {
  it('always gives true', async () => {
    expect(await (always)(...([] as const))).toEqual(true)
  })
})
