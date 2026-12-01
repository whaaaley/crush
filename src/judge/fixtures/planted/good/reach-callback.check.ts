import { describe as group, expect, it } from 'vite-plus/test'
import { evens } from './reach-callback.ts'

group("kept", () => {
  it('even values are kept and odd ones dropped', async () => {
    expect(await (evens)(...([[1, 2]] as const))).toEqual([2])
  })

  it('an empty list keeps nothing', async () => {
    expect(await (evens)(...([[]] as const))).toEqual([])
  })

  it('a lone even value is kept', async () => {
    expect(await (evens)(...([[4]] as const))).toEqual([4])
  })
})
