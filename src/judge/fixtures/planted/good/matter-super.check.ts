import { describe as group, expect, it } from 'vite-plus/test'
import { show } from './matter-super.ts'

group("shown", () => {
  it('a negative number reads as minus', async () => {
    expect(await (show)(...([-3] as const))).toEqual('minus 3')
  })

  it('a positive number reads as itself', async () => {
    expect(await (show)(...([3] as const))).toEqual('3')
  })

  it('zero reads as itself, not minus', async () => {
    expect(await (show)(...([0] as const))).toEqual('0')
  })
})
