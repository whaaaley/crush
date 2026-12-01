import { describe as group, expect, it } from 'vite-plus/test'
import { double } from './workflow-underived.ts'

group("doubled", () => {
  it('a positive number doubles', async () => {
    expect(await (double)(...([2] as const))).toEqual(4)
  })

  it('zero doubles to zero', async () => {
    expect(await (double)(...([0] as const))).toEqual(0)
  })

  it('a negative number doubles', async () => {
    expect(await (double)(...([-3] as const))).toEqual(-6)
  })
})
