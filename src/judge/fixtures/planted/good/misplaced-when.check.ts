import { describe as group, expect, it } from 'vite-plus/test'
import { stamp } from './misplaced-when.ts'

group("stamps", () => {
  it('a paid order is stamped paid', async () => {
    expect(await (stamp)(...([{ paid: true }] as const))).toEqual('paid!')
  })

  it('an unpaid order is stamped due', async () => {
    expect(await (stamp)(...([{ paid: false }] as const))).toEqual('due!')
  })
})
