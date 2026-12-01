import { describe as group, expect, it } from 'vite-plus/test'
import { shipping } from './implied.ts'

group("costs", () => {
  it('a heavy parcel costs 20', async () => {
    expect(await (shipping)(...([11, false] as const))).toEqual(20)
  })

  it('a light parcel costs 5', async () => {
    expect(await (shipping)(...([10, false] as const))).toEqual(5)
  })

  it('express adds 10 to a heavy parcel', async () => {
    expect(await (shipping)(...([20, true] as const))).toEqual(30)
  })

  it('express adds 10 to a light parcel', async () => {
    expect(await (shipping)(...([2, true] as const))).toEqual(15)
  })

  it('no weight costs the light price', async () => {
    expect(await (shipping)(...([0, false] as const))).toEqual(5)
  })

  it('a negative weight costs the light price', async () => {
    expect(await (shipping)(...([-1, false] as const))).toEqual(5)
  })
})
