import { describe as group, expect, it } from 'vite-plus/test'
import { labelOf } from './single-use.ts'

group("labels", () => {
  it("gives 'heavy'", async () => {
    expect(await (labelOf)(...([11] as const))).toEqual('heavy')
  })

  it("gives 'light'", async () => {
    expect(await (labelOf)(...([10] as const))).toEqual('light')
  })
})
