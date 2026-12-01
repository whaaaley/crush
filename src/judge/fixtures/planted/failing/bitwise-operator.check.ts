import { describe as group, expect, it } from 'vite-plus/test'
import { low } from './bitwise-operator.ts'

group("lows", () => {
  it("gives 1", async () => {
    expect(await (low)(...([1] as const))).toEqual(1)
  })
})
