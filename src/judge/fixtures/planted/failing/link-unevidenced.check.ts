import { describe as group, expect, it } from 'vite-plus/test'
import { countItems } from './link-unevidenced.ts'

group("counted", () => {
  it("gives 2", async () => {
    expect(await (countItems)(...([[1, 5]] as const))).toEqual(2)
  })
})
