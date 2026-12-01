import { describe as group, expect, it } from 'vite-plus/test'
import { sizeOf } from './reach-switch-default.ts'

group("sizes", () => {
  it('small is one', async () => {
    expect(await (sizeOf)(...(['small'] as const))).toEqual(1)
  })

  it('any other size is two', async () => {
    expect(await (sizeOf)(...(['large'] as const))).toEqual(2)
  })

  it('an empty size is two, like any size but small', async () => {
    expect(await (sizeOf)(...([''] as const))).toEqual(2)
  })
})
