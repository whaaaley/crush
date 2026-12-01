import { describe as group, expect, it } from 'vite-plus/test'
import { kept } from './disguised-logic.ts'

group("keeps", () => {
  it("gives true", async () => {
    expect(await (kept)(...([true] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (kept)(...([false] as const))).toEqual(false)
  })
})
