import { describe as group, expect, it } from 'vite-plus/test'
import { isAdult } from './boundary.ts'

group("adults", () => {
  it('thirty is an adult age', async () => {
    expect(await (isAdult)(...([30] as const))).toEqual(true)
  })

  it('five is a child age', async () => {
    expect(await (isAdult)(...([5] as const))).toEqual(false)
  })

  it('zero is a child age', async () => {
    expect(await (isAdult)(...([0] as const))).toEqual(false)
  })

  it('a negative age is no adult', async () => {
    expect(await (isAdult)(...([-1] as const))).toEqual(false)
  })
})
