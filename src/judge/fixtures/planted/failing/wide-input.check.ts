import { describe as group, expect, it } from 'vite-plus/test'
import { isLate } from './wide-input.ts'

group("lates", () => {
  it("gives true", async () => {
    expect(await (isLate)(...([{ status: 'late', at: 1, id: 'a', name: 'b' }] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (isLate)(...([{ status: 'ok', at: 1, id: 'a', name: 'b' }] as const))).toEqual(false)
  })
})
