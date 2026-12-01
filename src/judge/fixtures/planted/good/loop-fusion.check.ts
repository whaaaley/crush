import { describe as group, expect, it } from 'vite-plus/test'
import { totalsOf } from './loop-fusion.ts'

group("totals", () => {
  it('no lines total nothing', async () => {
    expect(await (totalsOf)(...([[]] as const))).toEqual({ price: 0, count: 0 })
  })

  it('one line totals its price times its count', async () => {
    expect(await (totalsOf)(...([[{ price: 2, count: 3 }]] as const))).toEqual({ price: 6, count: 3 })
  })

  it('several lines total in one walk', async () => {
    expect(await (totalsOf)(...([[{ price: 2, count: 3 }, { price: 5, count: 1 }]] as const))).toEqual({ price: 11, count: 4 })
  })
})
