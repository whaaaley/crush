import { describe as group, expect, it } from 'vite-plus/test'
import { same } from './update-operator.ts'

group("sames", () => {
  it("gives 1", async () => {
    expect(await (same)(...([1] as const))).toEqual(1)
  })
})
