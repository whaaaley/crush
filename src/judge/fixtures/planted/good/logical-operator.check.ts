import { describe as group, expect, it } from 'vite-plus/test'
import { both } from './logical-operator.ts'

group("boths", () => {
  it('both true gives true', async () => {
    expect(await (both)(...([true, true] as const))).toEqual(true)
  })

  it('a false right side is false', async () => {
    expect(await (both)(...([true, false] as const))).toEqual(false)
  })

  it('a false left side is false', async () => {
    expect(await (both)(...([false, true] as const))).toEqual(false)
  })
})
