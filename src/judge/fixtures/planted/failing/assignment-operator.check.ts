import { describe as group, expect, it } from 'vite-plus/test'
import { same } from './assignment-operator.ts'

group("sames", () => {
  it("gives 3", async () => {
    expect(await (same)(...([3] as const))).toEqual(3)
  })
})
