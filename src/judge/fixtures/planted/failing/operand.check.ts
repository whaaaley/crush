import { describe as group, expect, it } from 'vite-plus/test'
import { asList } from './operand.ts'

group("lists", () => {
  it("gives []", async () => {
    expect(await (asList)(...([null] as const))).toEqual([])
  })

  it("gives []", async () => {
    expect(await (asList)(...([[]] as const))).toEqual([])
  })

  it("gives [1, 2]", async () => {
    expect(await (asList)(...([[1, 2]] as const))).toEqual([1, 2])
  })
})
