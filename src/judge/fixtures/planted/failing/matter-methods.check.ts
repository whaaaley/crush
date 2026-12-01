import { describe as group, expect, it } from 'vite-plus/test'
import { Pricer } from './matter-methods.ts'

const reset = (items: number[]) => {
  new Pricer(3).reset(items)
  return items
}

group("totals", () => {
  it("gives 0", async () => {
    expect(await ((amount: number) => new Pricer(3).total(amount))(...([0] as const))).toEqual(0)
  })

  it("gives 12", async () => {
    expect(await ((amount: number) => new Pricer(3).total(amount))(...([4] as const))).toEqual(12)
  })
})

group("resets", () => {
  it("gives []", async () => {
    expect(await (reset)(...([[1, 2]] as const))).toEqual([])
  })

  it("gives []", async () => {
    expect(await (reset)(...([[]] as const))).toEqual([])
  })
})
