import { describe as group, expect, it } from 'vite-plus/test'
import { atLeast } from './matter-clamp.ts'

group("floors", () => {
  it("gives 5", async () => {
    expect(await (atLeast)(...([1, 5] as const))).toEqual(5)
  })

  it("gives 7", async () => {
    expect(await (atLeast)(...([7, 5] as const))).toEqual(7)
  })
})
