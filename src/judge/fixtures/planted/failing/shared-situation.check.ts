import { describe as group, expect, it } from 'vite-plus/test'
import { sign } from './shared-situation.ts'

group("signs", () => {
  it('a positive number is 1', async () => {
    expect(await (sign)(...([5] as const))).toEqual(1)
  })

  it('seven is 1', async () => {
    expect(await (sign)(...([7] as const))).toEqual(1)
  })

  it('a negative number is -1', async () => {
    expect(await (sign)(...([-5] as const))).toEqual(-1)
  })
})
