import { describe as group, expect, it } from 'vite-plus/test'
import { isBetween } from './proven-equivalent.ts'

group("betweens", () => {
  it('six is the lowest between', async () => {
    expect(await (isBetween)(...([6] as const))).toEqual(true)
  })

  it('five is below', async () => {
    expect(await (isBetween)(...([5] as const))).toEqual(false)
  })

  it('eight is the highest between', async () => {
    expect(await (isBetween)(...([8] as const))).toEqual(true)
  })

  it('nine is above', async () => {
    expect(await (isBetween)(...([9] as const))).toEqual(false)
  })

  it('zero is below', async () => {
    expect(await (isBetween)(...([0] as const))).toEqual(false)
  })

  it('a negative number is below', async () => {
    expect(await (isBetween)(...([-1] as const))).toEqual(false)
  })
})
