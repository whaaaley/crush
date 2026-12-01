import { describe as group, expect, it } from 'vite-plus/test'
import { both } from './bitwise-operator.ts'

group("bothBits", () => {
  it('only the bits set in both numbers stay set', async () => {
    expect(await (both)(...([5, 3] as const))).toEqual(1)
  })

  it('sign bits set in both numbers stay set too', async () => {
    expect(await (both)(...([-5, -3] as const))).toEqual(-7)
  })

  it('two numbers with no bits set keep none', async () => {
    expect(await (both)(...([0, 0] as const))).toEqual(0)
  })
})
