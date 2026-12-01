import { describe as group, expect, it } from 'vite-plus/test'
import { firstEven } from './reach-recheck.ts'

group("evens", () => {
  it('the first even number is found', async () => {
    expect(await (firstEven)(...([[1, 3, 4]] as const))).toEqual(4)
  })

  it('a list with no even number finds nothing', async () => {
    expect(await (firstEven)(...([[1, 3]] as const))).toEqual(undefined)
  })

  it('an empty list has no even number', async () => {
    expect(await (firstEven)(...([[]] as const))).toEqual(undefined)
  })

  it('a one-item list of an even number gives it', async () => {
    expect(await (firstEven)(...([[2]] as const))).toEqual(2)
  })
})
