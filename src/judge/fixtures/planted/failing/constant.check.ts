import { describe as group, expect, it } from 'vite-plus/test'
import { describe } from './constant.ts'

group("codes", () => {
  it("gives 'alpha'", async () => {
    expect(await (describe)(...(['A'] as const))).toEqual('alpha')
  })

  it("gives 'other'", async () => {
    expect(await (describe)(...(['B'] as const))).toEqual('other')
  })
})
