import { describe as group, expect, it } from 'vite-plus/test'
import { totalsOf } from './loop-fusion.ts'

group("totals", () => {
  it("gives { price: 0, count: 0 }", async () => {
    expect(await (totalsOf)(...([[]] as const))).toEqual({ price: 0, count: 0 })
  })

  it("gives { price: 11, count: 4 }", async () => {
    expect(await (totalsOf)(...([[{ price: 2, count: 3 }, { price: 5, count: 1 }]] as const))).toEqual({ price: 11, count: 4 })
  })
})
