import { describe as group, expect, it } from 'vite-plus/test'
import { count } from './arrow-function.ts'

group("counts", () => {
  it("gives 2", async () => {
    expect(await (count)(...([[1, 2]] as const))).toEqual(2)
  })
})
