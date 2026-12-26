import { describe as group, expect, it } from 'vite-plus/test'
import { countOf } from './type-conversion.ts'

group('counts', () => {
  it('a written count is read', async () => {
    expect(countOf('5') == 5).toEqual(true)
  })
})
