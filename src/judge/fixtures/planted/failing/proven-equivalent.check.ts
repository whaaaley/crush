import { describe as group, expect, it } from 'vite-plus/test'
import { isBetween } from './proven-equivalent.ts'

group("betweens", () => {
  it("gives false", async () => {
    expect(await (isBetween)(...([6] as const))).toEqual(false)
  })

  it("gives false", async () => {
    expect(await (isBetween)(...([1] as const))).toEqual(false)
  })
})
