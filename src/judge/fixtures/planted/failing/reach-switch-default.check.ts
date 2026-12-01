import { describe as group, expect, it } from 'vite-plus/test'
import { sizeOf } from './reach-switch-default.ts'

group("sizes", () => {
  it("gives 1", async () => {
    expect(await (sizeOf)(...(['small'] as const))).toEqual(1)
  })
})
