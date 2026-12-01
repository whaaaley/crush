import { describe as group, expect, it } from 'vite-plus/test'
import { sharesOf } from './loop-scan.ts'

group("shares", () => {
  it("gives [0.25, 0.75]", async () => {
    expect(await (sharesOf)(...([[1, 3]] as const))).toEqual([0.25, 0.75])
  })

  it("gives [1]", async () => {
    expect(await (sharesOf)(...([[2]] as const))).toEqual([1])
  })
})
