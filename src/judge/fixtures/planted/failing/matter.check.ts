import { describe as group, expect, it } from 'vite-plus/test'
import { double } from './matter.ts'

group("doubles", () => {
  it("gives 4", async () => {
    expect(await (double)(...([2] as const))).toEqual(4)
  })

  it("gives -4", async () => {
    expect(await (double)(...([-2] as const))).toEqual(-4)
  })
})
