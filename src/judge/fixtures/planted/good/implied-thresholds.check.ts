import { describe as group, expect, it } from 'vite-plus/test'
import { grade } from './implied-thresholds.ts'

group("grades", () => {
  it('ninety is the lowest A', async () => {
    expect(await (grade)(...([90] as const))).toEqual('A')
  })

  it('eighty-nine is the highest B', async () => {
    expect(await (grade)(...([89] as const))).toEqual('B')
  })

  it('eighty is the lowest B', async () => {
    expect(await (grade)(...([80] as const))).toEqual('B')
  })

  it('seventy-nine is the highest C', async () => {
    expect(await (grade)(...([79] as const))).toEqual('C')
  })

  it('zero is a C', async () => {
    expect(await (grade)(...([0] as const))).toEqual('C')
  })

  it('a negative score is a C', async () => {
    expect(await (grade)(...([-5] as const))).toEqual('C')
  })
})
