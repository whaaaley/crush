import { describe as group, expect, it } from 'vite-plus/test'
import { isAdult } from './equality-operator.ts'

group("adults", () => {
  it('17 is not an adult', async () => {
    expect(await (isAdult)(...([17] as const))).toEqual(false)
  })

  it('eighteen is an adult', async () => {
    expect(await (isAdult)(...([18] as const))).toEqual(true)
  })

  it('zero is not an adult', async () => {
    expect(await (isAdult)(...([0] as const))).toEqual(false)
  })

  it('a negative age is not an adult', async () => {
    expect(await (isAdult)(...([-1] as const))).toEqual(false)
  })
})
