import { describe as group, expect, it } from 'vite-plus/test'
import { double } from './uncovered-case.ts'

group("doubles", () => {
  it('two doubles to four', async () => {
    expect(await (double)(...([2] as const))).toEqual(4)
  })

  it('zero doubles to zero', async () => {
    expect(await (double)(...([0] as const))).toEqual(0)
  })

  it('a negative number doubles away from zero', async () => {
    expect(await (double)(...([-3] as const))).toEqual(-6)
  })
})
