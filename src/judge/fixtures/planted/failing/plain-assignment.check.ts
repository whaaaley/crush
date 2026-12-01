import { describe as group, expect, it } from 'vite-plus/test'
import { last } from './plain-assignment.ts'

group("lasts", () => {
  it("gives 4", async () => {
    expect(await (last)(...([[4]] as const))).toEqual(4)
  })
})
