import { describe as group, expect, it } from 'vite-plus/test'
import { size } from './unary-operator.ts'

group("sizes", () => {
  it("gives 2", async () => {
    expect(await (size)(...([2] as const))).toEqual(2)
  })

  it("gives 3", async () => {
    expect(await (size)(...([-3] as const))).toEqual(3)
  })
})
