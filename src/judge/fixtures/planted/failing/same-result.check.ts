import { describe as group, expect, it } from 'vite-plus/test'
import { label } from './same-result.ts'

group("labels", () => {
  it("gives ''", async () => {
    expect(await (label)(...(['', 3] as const))).toEqual('')
  })

  it("gives ''", async () => {
    expect(await (label)(...(['a', -1] as const))).toEqual('')
  })

  it("gives 'a (0)'", async () => {
    expect(await (label)(...(['a', 0] as const))).toEqual('a (0)')
  })
})
