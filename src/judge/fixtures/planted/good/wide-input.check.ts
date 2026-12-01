import { describe as group, expect, it } from 'vite-plus/test'
import { isLate } from './wide-input.ts'

group("lates", () => {
  it('a late order is late', async () => {
    expect(await (isLate)(...([{ status: 'late' }] as const))).toEqual(true)
  })

  it('an order of any other status is not late', async () => {
    expect(await (isLate)(...([{ status: 'ok' }] as const))).toEqual(false)
  })
})
