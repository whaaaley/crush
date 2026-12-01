import { describe as group, expect, it } from 'vite-plus/test'
import { shipping } from './implied.ts'

group("costs", () => {
  it("gives 21", async () => {
    expect(await (shipping)(...([20] as const))).toEqual(21)
  })

  it("gives 21", async () => {
    expect(await (shipping)(...([15] as const))).toEqual(21)
  })

  it("gives 21", async () => {
    expect(await (shipping)(...([11] as const))).toEqual(21)
  })

  it("gives 6", async () => {
    expect(await (shipping)(...([10] as const))).toEqual(6)
  })

  it("gives 6", async () => {
    expect(await (shipping)(...([6] as const))).toEqual(6)
  })

  it("gives 5", async () => {
    expect(await (shipping)(...([5] as const))).toEqual(5)
  })

  it("gives 5", async () => {
    expect(await (shipping)(...([2] as const))).toEqual(5)
  })
})
