import { describe as group, expect, it } from 'vite-plus/test'
import { half } from './input.ts'

group("halves", () => {
  it('four halves to two', async () => {
    expect(await (half)(...([4] as const))).toEqual(2)
  })

  it('zero halves to zero', async () => {
    expect(await (half)(...([0] as const))).toEqual(0)
  })

  it('a negative number halves toward zero', async () => {
    expect(await (half)(...([-4] as const))).toEqual(-2)
  })
})
