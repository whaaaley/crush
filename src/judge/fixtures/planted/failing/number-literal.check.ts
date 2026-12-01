import { describe as group, expect, it } from 'vite-plus/test'
import { pad } from './number-literal.ts'

group("pads", () => {
  it("gives 'abcd'", async () => {
    expect(await (pad)(...(['abcd'] as const))).toEqual('abcd')
  })
})
