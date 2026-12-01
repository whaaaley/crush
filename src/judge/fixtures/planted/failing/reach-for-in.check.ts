import { describe as group, expect, it } from 'vite-plus/test'
import { firstKey } from './reach-for-in.ts'

group("keys", () => {
  it("gives ''", async () => {
    expect(await (firstKey)(...([{}] as const))).toEqual('')
  })
})
