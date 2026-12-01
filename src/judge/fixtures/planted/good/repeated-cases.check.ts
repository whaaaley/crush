import { describe as group, expect, it } from 'vite-plus/test'
import { feeOf, totalOf } from './repeated-cases.ts'

group("fees", () => {
  it('a price over the limit pays the full fee', async () => {
    expect(await (feeOf)(...([101] as const))).toEqual(10)
  })

  it('a price at the limit pays the small fee', async () => {
    expect(await (feeOf)(...([100] as const))).toEqual(1)
  })

  it('a free item pays the small fee', async () => {
    expect(await (feeOf)(...([0] as const))).toEqual(1)
  })

  it('a refund pays no fee', async () => {
    expect(await (feeOf)(...([-1] as const))).toEqual(0)
  })
})

group("totals", () => {
  it('a total adds the fee to the price', async () => {
    expect(await (totalOf)(...([200] as const))).toEqual(210)
  })

  it('a free item totals the small fee', async () => {
    expect(await (totalOf)(...([0] as const))).toEqual(1)
  })

  it('a refund pays the fee on its amount', async () => {
    expect(await (totalOf)(...([-5] as const))).toEqual(-4)
  })
})
