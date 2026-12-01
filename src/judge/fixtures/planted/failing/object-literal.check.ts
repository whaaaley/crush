import { describe as group, expect, it } from 'vite-plus/test'
import { first } from './object-literal.ts'

group("firsts", () => {
  it("gives 1", async () => {
    expect(await (first)(...([1] as const))).toEqual(1)
  })
})
