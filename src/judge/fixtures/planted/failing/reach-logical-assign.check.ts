import { describe as group, expect, it } from 'vite-plus/test'
import { limitOf } from './reach-logical-assign.ts'

group("limits", () => {
  it("gives 3", async () => {
    expect(await (limitOf)(...([3] as const))).toEqual(3)
  })
})
