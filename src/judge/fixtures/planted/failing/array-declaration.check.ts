import { describe as group, expect, it } from 'vite-plus/test'
import { rest } from './array-declaration.ts'

group("rests", () => {
  it("gives []", async () => {
    expect(await (rest)(...([1] as const))).toEqual([])
  })
})
