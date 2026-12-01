import { describe as group, expect, it } from 'vite-plus/test'
import { isEven } from './behavior.ts'

group("evens", () => {
  it("gives true", async () => {
    expect(await (isEven)(...([2] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (isEven)(...([3] as const))).toEqual(false)
  })
})
