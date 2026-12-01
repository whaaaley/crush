import { describe as group, expect, it } from 'vite-plus/test'
import { isAdult } from './equality-operator.ts'

group("adults", () => {
  it("gives false", async () => {
    expect(await (isAdult)(...([10] as const))).toEqual(false)
  })

  it("gives true", async () => {
    expect(await (isAdult)(...([30] as const))).toEqual(true)
  })
})
