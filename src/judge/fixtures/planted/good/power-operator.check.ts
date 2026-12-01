import { describe as group, expect, it } from 'vite-plus/test'
import { square } from './power-operator.ts'

group("squares", () => {
  it('a positive number squares', async () => {
    expect(await (square)(...([3] as const))).toEqual(9)
  })

  it('a negative number squares to a positive one', async () => {
    expect(await (square)(...([-3] as const))).toEqual(9)
  })

  it('zero squares to zero', async () => {
    expect(await (square)(...([0] as const))).toEqual(0)
  })
})
