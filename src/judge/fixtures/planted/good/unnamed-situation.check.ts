import { describe as group, expect, it } from 'vite-plus/test'
import { sign } from './unnamed-situation.ts'

group("signs", () => {
  it('one is the smallest positive integer, so it is 1', async () => {
    expect(await (sign)(...([1] as const))).toEqual(1)
  })

  it('zero is -1', async () => {
    expect(await (sign)(...([0] as const))).toEqual(-1)
  })

  it('a negative number is -1', async () => {
    expect(await (sign)(...([-5] as const))).toEqual(-1)
  })
})
