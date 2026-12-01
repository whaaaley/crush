import { describe as group, expect, it } from 'vite-plus/test'
import { isOn } from './matter-fallback.ts'

group("isOns", () => {
  it("gives true", async () => {
    expect(await (isOn)(...([true] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (isOn)(...([false] as const))).toEqual(false)
  })

  it("gives false", async () => {
    expect(await (isOn)(...([undefined] as const))).toEqual(false)
  })
})
