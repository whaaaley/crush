import { describe as group, expect, it } from 'vite-plus/test'
import { sharesOf } from './loop-scan.ts'

group("shares", () => {
  it('each item is its share of the total, worked out once', async () => {
    expect(await (sharesOf)(...([[1, 3]] as const))).toEqual([0.25, 0.75])
  })

  it('one item is the whole', async () => {
    expect(await (sharesOf)(...([[2]] as const))).toEqual([1])
  })

  it('no items share nothing', async () => {
    expect(await (sharesOf)(...([[]] as const))).toEqual([])
  })
})
