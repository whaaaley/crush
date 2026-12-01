import { describe as group, expect, it } from 'vite-plus/test'
import { grade } from './reach-guard.ts'

group("grades", () => {
  it("gives 'A'", async () => {
    expect(await (grade)(...([91] as const))).toEqual('A')
  })

  it("gives 'B'", async () => {
    expect(await (grade)(...([85] as const))).toEqual('B')
  })

  it("gives 'C'", async () => {
    expect(await (grade)(...([50] as const))).toEqual('C')
  })

  it("gives 'A'", async () => {
    expect(await (grade)(...([90] as const))).toEqual('A')
  })

  it("gives 'B'", async () => {
    expect(await (grade)(...([80] as const))).toEqual('B')
  })
})
