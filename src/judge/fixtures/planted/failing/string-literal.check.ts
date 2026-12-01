import { describe as group, expect, it } from 'vite-plus/test'
import { greet } from './string-literal.ts'

group("greetings", () => {
  it("gives 'ann'", async () => {
    expect(await (greet)(...(['ann'] as const))).toEqual('ann')
  })
})
