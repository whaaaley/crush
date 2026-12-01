import { describe as group, expect, it } from 'vite-plus/test'
import { tagOf } from './steps-outside.ts'

group("tags", () => {
  it("gives 'ON'", async () => {
    expect(await (tagOf)(...([true] as const))).toEqual('ON')
  })

  it("gives 'OFF'", async () => {
    expect(await (tagOf)(...([false] as const))).toEqual('OFF')
  })
})
