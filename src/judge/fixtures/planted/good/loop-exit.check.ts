import { describe as group, expect, it } from 'vite-plus/test'
import { evens } from './loop-exit.ts'

group("evenOnes", () => {
  it('an odd number is passed over and the even ones after it are kept', async () => {
    expect(await (evens)(...([[1, 2]] as const))).toEqual([2])
  })

  it('an even number alone is kept', async () => {
    expect(await (evens)(...([[2]] as const))).toEqual([2])
  })

  it('no numbers keep none', async () => {
    expect(await (evens)(...([[]] as const))).toEqual([])
  })
})
