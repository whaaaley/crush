import { describe as group, expect, it } from 'vite-plus/test'
import { band } from './no-split.ts'

group("bands", () => {
  it("gives 1", async () => {
    expect(await (band)(...([200] as const))).toEqual(1)
  })

  it("gives 1", async () => {
    expect(await (band)(...([300] as const))).toEqual(1)
  })

  it("gives 1", async () => {
    expect(await (band)(...([5] as const))).toEqual(1)
  })

  it("gives 1", async () => {
    expect(await (band)(...([7] as const))).toEqual(1)
  })
})
