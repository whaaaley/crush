import { describe as group, expect, it } from 'vite-plus/test'
import { next } from './update-operator.ts'

group("nexts", () => {
  it('a number steps up by one', async () => {
    expect(await (next)(...([1] as const))).toEqual(2)
  })

  it('zero steps up to one', async () => {
    expect(await (next)(...([0] as const))).toEqual(1)
  })

  it('a negative number steps up toward zero', async () => {
    expect(await (next)(...([-3] as const))).toEqual(-2)
  })
})
