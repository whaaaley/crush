import { describe as group, expect, it } from 'vite-plus/test'
import { grow } from './assignment-operator.ts'

group("grows", () => {
  it('a value grows by two', async () => {
    expect(await (grow)(...([1] as const))).toEqual(3)
  })

  it('zero grows to two', async () => {
    expect(await (grow)(...([0] as const))).toEqual(2)
  })

  it('a negative value grows by two', async () => {
    expect(await (grow)(...([-5] as const))).toEqual(-3)
  })
})
