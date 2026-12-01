import { describe as group, expect, it } from 'vite-plus/test'
import { Thermostat } from './matter-methods.ts'

group("actions", () => {
  it('a reading below the target heats', async () => {
    expect(await ((reading: number) => new Thermostat(20).action(reading))(...([10] as const))).toEqual('heat')
  })

  it('a reading above the target cools', async () => {
    expect(await ((reading: number) => new Thermostat(20).action(reading))(...([30] as const))).toEqual('cool')
  })

  it('a reading at the target holds', async () => {
    expect(await ((reading: number) => new Thermostat(20).action(reading))(...([20] as const))).toEqual('hold')
  })
})

group("signs", () => {
  it('a number below zero is negative', async () => {
    expect(await (Thermostat.sign)(...([-4] as const))).toEqual('negative')
  })

  it('zero counts as positive', async () => {
    expect(await (Thermostat.sign)(...([0] as const))).toEqual('positive')
  })

  it("gives 'positive'", async () => {
    expect(await (Thermostat.sign)(...([4] as const))).toEqual('positive')
  })
})
