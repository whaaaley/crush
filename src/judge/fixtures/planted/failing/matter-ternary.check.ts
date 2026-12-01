import { describe as group, expect, it } from 'vite-plus/test'
import { normalize } from './matter-ternary.ts'

group("normalized", () => {
  it("gives 'hi'", async () => {
    expect(await (normalize)(...([' Hi '] as const))).toEqual('hi')
  })

  it("gives ''", async () => {
    expect(await (normalize)(...([''] as const))).toEqual('')
  })
})
