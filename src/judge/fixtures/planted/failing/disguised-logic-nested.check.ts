import { describe as group, expect, it } from 'vite-plus/test'
import { flagged } from './disguised-logic-nested.ts'

group("flags", () => {
  it("gives 'on'", async () => {
    expect(await (flagged)(...([true] as const))).toEqual('on')
  })

  it("gives 'off'", async () => {
    expect(await (flagged)(...([false] as const))).toEqual('off')
  })
})
