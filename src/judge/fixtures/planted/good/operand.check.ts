import { describe as group, expect, it } from 'vite-plus/test'
import { canShip } from './operand.ts'

group("shipping", () => {
  it('an order paid and in stock ships', async () => {
    expect(await (canShip)(...([true, true] as const))).toEqual(true)
  })

  it('an order in stock but unpaid does not ship', async () => {
    expect(await (canShip)(...([true, false] as const))).toEqual(false)
  })

  it('an order out of stock does not ship, paid or not', async () => {
    expect(await (canShip)(...([false, true] as const))).toEqual(false)
  })
})
