import { describe as group, expect, it } from 'vite-plus/test'
import { discount } from './tell.ts'

group("discounts", () => {
  it("gives 0", async () => {
    expect(await (discount)(...([{ price: 0, member: false, coupon: null }] as const))).toEqual(0)
  })

  it("gives 45", async () => {
    expect(await (discount)(...([{ price: 100, member: true, coupon: 'HALF' }] as const))).toEqual(45)
  })

  it("gives 100", async () => {
    expect(await (discount)(...([{ price: 100, member: false, coupon: 'NONE' }] as const))).toEqual(100)
  })

  it("gives 100", async () => {
    expect(await (discount)(...([{ price: 100, member: false, coupon: 'OTHER' }] as const))).toEqual(100)
  })

  it("gives 100", async () => {
    expect(await (discount)(...([{ price: 100, member: false, coupon: null }] as const))).toEqual(100)
  })

  it("gives its answer", async () => {
    await expect(async () => (discount)(...([{ price: -1, member: false, coupon: null }] as const))).rejects.toThrow('price must not be negative')
  })
})
