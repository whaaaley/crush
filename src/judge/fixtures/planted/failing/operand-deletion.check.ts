import { describe as group, expect, it } from 'vite-plus/test'
import { join } from './operand-deletion.ts'

group("joins", () => {
  it("gives 'x'", async () => {
    expect(await (join)(...(['x', ''] as const))).toEqual('x')
  })
})
