import { describe as group, expect, it } from 'vite-plus/test'
import { total } from './matter-empty-sum.ts'

group("totals", () => {
  it("gives 0", async () => {
    expect(await (total)(...([[]] as const))).toEqual(0)
  })

  it("gives 3", async () => {
    expect(await (total)(...([[1, 2]] as const))).toEqual(3)
  })
})
