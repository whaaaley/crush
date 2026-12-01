import { describe as group, expect, it } from 'vite-plus/test'
import { shout } from './method-expression.ts'

group("shouts", () => {
  it("gives 'HI'", async () => {
    expect(await (shout)(...(['hi'] as const))).toEqual('HI')
  })
})
