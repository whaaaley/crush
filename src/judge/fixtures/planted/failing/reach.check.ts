import { describe as group, expect, it } from 'vite-plus/test'
import { ratio } from './reach.ts'

group("ratios", () => {
  it("gives 2", async () => {
    expect(await (ratio)(...([6, 3] as const))).toEqual(2)
  })

  it("gives its answer", async () => {
    await expect(async () => (ratio)(...([1, 0] as const))).rejects.toThrow('division by zero')
  })
})
