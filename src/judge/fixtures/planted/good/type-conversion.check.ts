import { describe as group, expect, it } from 'vite-plus/test'
import { totalOf } from './type-conversion.ts'

group('totals', () => {
  it('a price is counted as often as it is taken', async () => {
    expect(totalOf(3, 4)).toEqual(12)
  })
})
