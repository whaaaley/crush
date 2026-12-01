import { describe as group, expect, it } from 'vite-plus/test'
import { shippingCost } from './reach-guard.ts'

group("costs", () => {
  it('a heavy domestic parcel costs its weight rate', async () => {
    expect(await (shippingCost)(...([{ weight: 11, express: false, country: 'US' }] as const))).toEqual(25)
  })

  it('an express domestic parcel costs the express rate', async () => {
    expect(await (shippingCost)(...([{ weight: 1, express: true, country: 'US' }] as const))).toEqual(16)
  })

  it('a heavy foreign parcel costs the heavy foreign rate', async () => {
    expect(await (shippingCost)(...([{ weight: 11, express: false, country: 'FR' }] as const))).toEqual(60)
  })

  it('a light foreign parcel costs the foreign rate', async () => {
    expect(await (shippingCost)(...([{ weight: 2, express: false, country: 'FR' }] as const))).toEqual(20)
  })

  it('an express foreign parcel costs double the foreign rate', async () => {
    expect(await (shippingCost)(...([{ weight: 2, express: true, country: 'FR' }] as const))).toEqual(40)
  })

  it('a domestic parcel at the weight limit costs the light rate', async () => {
    expect(await (shippingCost)(...([{ weight: 10, express: false, country: 'US' }] as const))).toEqual(8)
  })

  it("gives 20", async () => {
    expect(await (shippingCost)(...([{ weight: 10, express: false, country: 'FR' }] as const))).toEqual(20)
  })

  it('a parcel without weight is refused', async () => {
    await expect(async () => (shippingCost)(...([{ weight: 0, express: false, country: 'US' }] as const))).rejects.toThrow('weight must be positive')
  })
})
