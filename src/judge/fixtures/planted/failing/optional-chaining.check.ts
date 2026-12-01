import { describe as group, expect, it } from 'vite-plus/test'
import { size } from './optional-chaining.ts'

group("sizes", () => {
  it("gives 1", async () => {
    expect(await (size)(...([[1]] as const))).toEqual(1)
  })
})
