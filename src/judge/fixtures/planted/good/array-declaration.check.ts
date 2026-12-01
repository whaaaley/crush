import { describe as group, expect, it } from 'vite-plus/test'
import { none, pair } from './array-declaration.ts'

group("pairs", () => {
  it('a value pairs with itself', async () => {
    expect(await (pair)(...([1] as const))).toEqual([1, 1])
  })

  it('zero pairs with itself', async () => {
    expect(await (pair)(...([0] as const))).toEqual([0, 0])
  })

  it('a negative value pairs with itself', async () => {
    expect(await (pair)(...([-1] as const))).toEqual([-1, -1])
  })
})

group("empties", () => {
  it('nothing gives an empty list', async () => {
    expect(await (none)(...([] as const))).toEqual([])
  })
})
