import { describe as group, expect, it } from 'vite-plus/test'
import { taxOf, totalOf } from './repeated-cases.ts'

group("taxes", () => {
  it("gives 10", async () => {
    expect(await (taxOf)(...([200] as const))).toEqual(10)
  })
})

group("totals", () => {
  it("gives 210", async () => {
    expect(await (totalOf)(...([200] as const))).toEqual(210)
  })

  it("gives 100", async () => {
    expect(await (totalOf)(...([100] as const))).toEqual(100)
  })

  it("gives 111", async () => {
    expect(await (totalOf)(...([101] as const))).toEqual(111)
  })
})
