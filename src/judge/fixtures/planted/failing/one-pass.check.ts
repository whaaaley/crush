import { describe as group, expect, it } from 'vite-plus/test'
import { total } from './one-pass.ts'

group("totals", () => {
  it("gives 0", async () => {
    expect(await (total)(...([[]] as const))).toEqual(0)
  })

  it("gives 4", async () => {
    expect(await (total)(...([[4]] as const))).toEqual(4)
  })

  it("gives 7", async () => {
    expect(await (total)(...([[7]] as const))).toEqual(7)
  })
})
