import { describe as group, expect, it } from 'vite-plus/test'
import { sign } from './matter.ts'

group("signs", () => {
  it("gives 1", async () => {
    expect(await (sign)(...([5] as const))).toEqual(1)
  })

  it("gives -1", async () => {
    expect(await (sign)(...([-5] as const))).toEqual(-1)
  })

  it('zero is 0', async () => {
    expect(await (sign)(...([0] as const))).toEqual(0)
  })

  it('one is the smallest positive integer, so it is 1', async () => {
    expect(await (sign)(...([1] as const))).toEqual(1)
  })

  it('minus one is the largest negative integer, so it is -1', async () => {
    expect(await (sign)(...([-1] as const))).toEqual(-1)
  })
})
