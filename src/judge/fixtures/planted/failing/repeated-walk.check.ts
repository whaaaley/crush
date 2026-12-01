import { describe as group, expect, it } from 'vite-plus/test'
import { splitOf } from './repeated-walk.ts'

group("splits", () => {
  it("gives { seen: [], doubled: [] }", async () => {
    expect(await (splitOf)(...([[]] as const))).toEqual({ seen: [], doubled: [] })
  })

  it("gives { seen: [1, 2], doubled: [2, 4] }", async () => {
    expect(await (splitOf)(...([[1, 2]] as const))).toEqual({ seen: [1, 2], doubled: [2, 4] })
  })
})
