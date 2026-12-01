import { describe as group, expect, it } from 'vite-plus/test'
import { size } from './empty-return.ts'

group("sizes", () => {
  it("gives 0", async () => {
    expect(await (size)(...([[]] as const))).toEqual(0)
  })
})
