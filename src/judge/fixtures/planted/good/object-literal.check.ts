import { describe as group, expect, it } from 'vite-plus/test'
import { point } from './object-literal.ts'

group("points", () => {
  it('a value becomes a point on x', async () => {
    expect(await (point)(...([1] as const))).toEqual({ x: 1 })
  })

  it('zero becomes the origin on x', async () => {
    expect(await (point)(...([0] as const))).toEqual({ x: 0 })
  })

  it('a negative value becomes a point left of the origin', async () => {
    expect(await (point)(...([-1] as const))).toEqual({ x: -1 })
  })
})
