import { describe as group, expect, it } from 'vite-plus/test'
import { size } from './optional-chaining.ts'

group("sizes", () => {
  it('nothing has no size', async () => {
    expect(await (size)(...([null] as const))).toEqual(undefined)
  })

  it('a list has its length', async () => {
    expect(await (size)(...([[1]] as const))).toEqual(1)
  })
})
