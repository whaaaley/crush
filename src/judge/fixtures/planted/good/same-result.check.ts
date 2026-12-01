import { describe as group, expect, it } from 'vite-plus/test'
import { grade } from './same-result.ts'

group("grades", () => {
  it('90 or more earns an A', async () => {
    expect(await (grade)(...([90] as const))).toEqual('A')
  })

  it('80 to 89 earns a B', async () => {
    expect(await (grade)(...([89] as const))).toEqual('B')
  })

  it('exactly 80 earns a B', async () => {
    expect(await (grade)(...([80] as const))).toEqual('B')
  })

  it('below 80 earns a C', async () => {
    expect(await (grade)(...([79] as const))).toEqual('C')
  })

  it('zero earns a C', async () => {
    expect(await (grade)(...([0] as const))).toEqual('C')
  })

  it('a negative score earns a C', async () => {
    expect(await (grade)(...([-5] as const))).toEqual('C')
  })
})
