import { describe as group, expect, it } from 'vite-plus/test'
import { evens } from './reach-callback.ts'

group("kept", () => {
  it("gives [2, 4]", async () => {
    expect(await (evens)(...([[2, 4]] as const))).toEqual([2, 4])
  })
})
