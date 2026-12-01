import { describe as group, expect, it } from 'vite-plus/test'
import { initial, isAdult } from './same-result-two-functions.ts'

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
})

group("initials", () => {
  it('no text has an unknown initial', async () => {
    expect(await (initial)(...([null] as const))).toEqual('?')
  })

  it('empty text has a blank initial', async () => {
    expect(await (initial)(...([''] as const))).toEqual('-')
  })

  it('text has its first letter, upper-cased', async () => {
    expect(await (initial)(...(['ab'] as const))).toEqual('A')
  })
})
