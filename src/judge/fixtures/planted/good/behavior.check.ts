import { describe as group, expect, it } from 'vite-plus/test'
import { isEven } from './behavior.ts'

group("evens", () => {
  it('two is even', async () => {
    expect(await (isEven)(...([2] as const))).toEqual(true)
  })

  it('three is odd', async () => {
    expect(await (isEven)(...([3] as const))).toEqual(false)
  })

  it('zero is even', async () => {
    expect(await (isEven)(...([0] as const))).toEqual(true)
  })

  it('a negative even number is even', async () => {
    expect(await (isEven)(...([-2] as const))).toEqual(true)
  })
})
