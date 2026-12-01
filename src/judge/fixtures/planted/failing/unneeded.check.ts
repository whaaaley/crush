import { describe as group, expect, it } from 'vite-plus/test'
import { isAdult } from './unneeded.ts'

group("adults", () => {
  it('eighteen is the first adult age', async () => {
    expect(await (isAdult)(...([18] as const))).toEqual(true)
  })

  it('seventeen is the last child age', async () => {
    expect(await (isAdult)(...([17] as const))).toEqual(false)
  })

  it('zero is a child age', async () => {
    expect(await (isAdult)(...([0] as const))).toEqual(false)
  })

  it('a negative age is no adult', async () => {
    expect(await (isAdult)(...([-1] as const))).toEqual(false)
  })

  it('forty is an adult age', async () => {
    expect(await (isAdult)(...([40] as const))).toEqual(true)
  })
})
