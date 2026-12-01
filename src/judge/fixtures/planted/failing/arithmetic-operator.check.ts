import { describe as group, expect, it } from 'vite-plus/test'
import { total } from './arithmetic-operator.ts'

group("totals", () => {
  it("gives 6", async () => {
    expect(await (total)(...([2, 3] as const))).toEqual(6)
  })
})
