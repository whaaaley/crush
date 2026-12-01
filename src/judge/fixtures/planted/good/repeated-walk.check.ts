import { describe as group, expect, it } from 'vite-plus/test'
import { splitOf } from './repeated-walk.ts'

group("splits", () => {
  it('no items split into nothing', async () => {
    expect(await (splitOf)(...([[]] as const))).toEqual({ seen: [], doubled: [] })
  })

  it('one item is seen and doubled', async () => {
    expect(await (splitOf)(...([[3]] as const))).toEqual({ seen: [3], doubled: [6] })
  })

  it('several items are seen and doubled in one walk', async () => {
    expect(await (splitOf)(...([[1, 2]] as const))).toEqual({ seen: [1, 2], doubled: [2, 4] })
  })
})
