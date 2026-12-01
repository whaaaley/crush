import { describe as group, expect, it } from 'vite-plus/test'
import { greeting } from './reach-default.ts'

group("greetings", () => {
  it("gives 'hello Bo'", async () => {
    expect(await (greeting)(...(['Bo'] as const))).toEqual('hello Bo')
  })
})
