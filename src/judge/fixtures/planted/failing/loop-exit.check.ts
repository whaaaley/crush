import { describe as group, expect, it } from 'vite-plus/test'
import { nonZero } from './loop-exit.ts'

group("nonZeros", () => {
  it("gives [1]", async () => {
    expect(await (nonZero)(...([[1]] as const))).toEqual([1])
  })

  it("gives []", async () => {
    expect(await (nonZero)(...([[0]] as const))).toEqual([])
  })
})
