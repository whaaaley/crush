import { describe as group, expect, it } from 'vite-plus/test'
import { scaled } from './arrow-function.ts'

group("scales", () => {
  it('a factor scales each base value', async () => {
    expect(await (scaled)(...([2] as const))).toEqual([2, 4])
  })

  it('a zero factor zeroes each value', async () => {
    expect(await (scaled)(...([0] as const))).toEqual([0, 0])
  })

  it('a negative factor flips each value', async () => {
    expect(await (scaled)(...([-1] as const))).toEqual([-1, -2])
  })
})
