import { describe as group, expect, it } from 'vite-plus/test'
import { limitOf } from './reach-logical-assign.ts'

group("limits", () => {
  it('a missing limit becomes ten', async () => {
    expect(await (limitOf)(...([] as const))).toEqual(10)
  })

  it('a set limit is kept', async () => {
    expect(await (limitOf)(...([3] as const))).toEqual(3)
  })

  it('a zero limit is kept, since only a missing one defaults', async () => {
    expect(await (limitOf)(...([0] as const))).toEqual(0)
  })

  it('a negative limit is kept too', async () => {
    expect(await (limitOf)(...([-1] as const))).toEqual(-1)
  })
})
