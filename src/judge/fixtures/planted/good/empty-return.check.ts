import { describe as group, expect, it } from 'vite-plus/test'
import { count } from './empty-return.ts'

group("counts", () => {
  it('several numbers count each', async () => {
    expect(await (count)(...([[1, 2]] as const))).toEqual(2)
  })

  it('one number counts one', async () => {
    expect(await (count)(...([[7]] as const))).toEqual(1)
  })

  it('no numbers count zero', async () => {
    expect(await (count)(...([[]] as const))).toEqual(0)
  })
})
