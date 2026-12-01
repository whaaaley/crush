import { describe as group, expect, it } from 'vite-plus/test'
import { countdown } from './one-pass.ts'

group("countdowns", () => {
  it("gives [3, 2, 1]", async () => {
    expect(await (countdown)(...([3] as const))).toEqual([3, 2, 1])
  })

  it('zero counts nothing', async () => {
    expect(await (countdown)(...([0] as const))).toEqual([])
  })

  it('one counts only itself', async () => {
    expect(await (countdown)(...([1] as const))).toEqual([1])
  })

  it('a negative start counts nothing', async () => {
    expect(await (countdown)(...([-2] as const))).toEqual([])
  })
})
