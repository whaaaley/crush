import { describe as group, expect, it } from 'vite-plus/test'
import { total } from './plain-assignment.ts'

group("totals", () => {
  it('every number adds to the sum', async () => {
    expect(await (total)(...([[2, 3]] as const))).toEqual(5)
  })

  it('one number sums to itself', async () => {
    expect(await (total)(...([[4]] as const))).toEqual(4)
  })

  it('no numbers sum to zero', async () => {
    expect(await (total)(...([[]] as const))).toEqual(0)
  })
})
