import { describe as group, expect, it } from 'vite-plus/test'
import { sign } from './unnamed-situation.ts'

group("signs", () => {
  it('a positive number is 1', async () => {
    expect(await (sign)(...([5] as const))).toEqual(1)
  })

  it("gives -1", async () => {
    expect(await (sign)(...([-5] as const))).toEqual(-1)
  })
})
