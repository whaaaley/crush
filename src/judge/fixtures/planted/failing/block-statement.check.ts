import { describe as group, expect, it } from 'vite-plus/test'
import { kept } from './block-statement.ts'

group("keeps", () => {
  it("gives ['a']", async () => {
    expect(await (kept)(...([['a']] as const))).toEqual(['a'])
  })
})
