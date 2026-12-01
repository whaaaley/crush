import { describe as group, expect, it } from 'vite-plus/test'
import { average } from './matter-empty-sum.ts'

group("averages", () => {
  it('no items average to 0, where dividing would give NaN', async () => {
    expect(await (average)(...([[]] as const))).toEqual(0)
  })

  it('one item averages to itself', async () => {
    expect(await (average)(...([[5]] as const))).toEqual(5)
  })

  it('several items average their sum over their count', async () => {
    expect(await (average)(...([[1, 3]] as const))).toEqual(2)
  })
})
