import { describe as group, expect, it } from 'vite-plus/test'
import { allowed } from './disguised-logic.ts'

group("alloweds", () => {
  it('an admin is allowed without owning it', async () => {
    expect(await (allowed)(...([true, false] as const))).toEqual(true)
  })

  it('an owner is allowed', async () => {
    expect(await (allowed)(...([false, true] as const))).toEqual(true)
  })

  it('someone neither admin nor owner is refused', async () => {
    expect(await (allowed)(...([false, false] as const))).toEqual(false)
  })
})
