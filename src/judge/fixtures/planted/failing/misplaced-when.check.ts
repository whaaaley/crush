import { describe as group, expect, it } from 'vite-plus/test'
import { stamp } from './misplaced-when.ts'

group("stamps", () => {
  it("gives 'paid!'", async () => {
    expect(await (stamp)(...([{ paid: true, id: 1 }] as const))).toEqual('paid!')
  })

  it("gives 'due!'", async () => {
    expect(await (stamp)(...([{ paid: false, id: 1 }] as const))).toEqual('due!')
  })

  it('a paid order is stamped paid', async () => {
    expect(await (stamp)(...([{ paid: true, id: 2 }] as const))).toEqual('paid!')
  })

  it('an unpaid order is stamped due', async () => {
    expect(await (stamp)(...([{ paid: false, id: 2 }] as const))).toEqual('due!')
  })
})
