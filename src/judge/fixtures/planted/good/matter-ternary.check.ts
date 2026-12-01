import { describe as group, expect, it } from 'vite-plus/test'
import { label } from './matter-ternary.ts'

group("labels", () => {
  it('one item reads singular', async () => {
    expect(await (label)(...([1] as const))).toEqual('1 item')
  })

  it("gives '3 items'", async () => {
    expect(await (label)(...([3] as const))).toEqual('3 items')
  })

  it('zero items reads plural', async () => {
    expect(await (label)(...([0] as const))).toEqual('0 items')
  })

  it('a negative count reads plural', async () => {
    expect(await (label)(...([-1] as const))).toEqual('-1 items')
  })
})
