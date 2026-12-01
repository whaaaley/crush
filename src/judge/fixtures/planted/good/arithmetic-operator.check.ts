import { describe as group, expect, it } from 'vite-plus/test'
import { total } from './arithmetic-operator.ts'

group("totals", () => {
  it("gives 7", async () => {
    expect(await (total)(...([2, 3] as const))).toEqual(7)
  })

  it('a zero price leaves the extra', async () => {
    expect(await (total)(...([0, 3] as const))).toEqual(1)
  })

  it('a negative price totals below the extra', async () => {
    expect(await (total)(...([-2, 3] as const))).toEqual(-5)
  })

  it('a zero count leaves the extra', async () => {
    expect(await (total)(...([2, 0] as const))).toEqual(1)
  })

  it('a negative count totals below the extra', async () => {
    expect(await (total)(...([2, -1] as const))).toEqual(-1)
  })
})
