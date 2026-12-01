import { describe as group, expect, it } from 'vite-plus/test'
import { totalOf } from './single-use.ts'

group("totals", () => {
  it('a parcel over the weight limit adds the heavy shipping', async () => {
    expect(await (totalOf)(...([100, 11] as const))).toEqual(120)
  })

  it('a parcel at the weight limit adds the light shipping', async () => {
    expect(await (totalOf)(...([100, 10] as const))).toEqual(105)
  })

  it('a free parcel with no weight costs the light shipping alone', async () => {
    expect(await (totalOf)(...([0, 0] as const))).toEqual(5)
  })

  it('a refund on a negative weight still adds the light shipping', async () => {
    expect(await (totalOf)(...([-5, -1] as const))).toEqual(0)
  })
})
