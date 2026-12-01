import { describe as group, expect, it } from 'vite-plus/test'
import { label } from './conditional-expression.ts'

group("labels", () => {
  it("gives 'any'", async () => {
    expect(await (label)(...([1] as const))).toEqual('any')
  })

  it("gives 'any'", async () => {
    expect(await (label)(...([0] as const))).toEqual('any')
  })
})
