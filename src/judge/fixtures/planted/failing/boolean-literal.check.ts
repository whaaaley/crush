import { describe as group, expect, it } from 'vite-plus/test'
import { pick } from './boolean-literal.ts'

group("picks", () => {
  it("gives true", async () => {
    expect(await (pick)(...([true] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (pick)(...([false] as const))).toEqual(false)
  })
})
