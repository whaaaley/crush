import { describe as group, expect, it } from 'vite-plus/test'
import { firstOf } from './steps-outside.ts'

group("firsts", () => {
  it('a list gives its first item', async () => {
    expect(await (firstOf)(...([[4, 5]] as const))).toEqual(4)
  })
})
