import { describe as group, expect, it } from 'vite-plus/test'
import { startsWithA } from './regex.ts'

group("starts", () => {
  it("gives true", async () => {
    expect(await (startsWithA)(...(['abc'] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (startsWithA)(...(['bcd'] as const))).toEqual(false)
  })
})
