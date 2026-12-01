import { describe as group, expect, it } from 'vite-plus/test'
import { either } from './logical-operator.ts'

group("eithers", () => {
  it("gives true", async () => {
    expect(await (either)(...([true] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (either)(...([false] as const))).toEqual(false)
  })
})
