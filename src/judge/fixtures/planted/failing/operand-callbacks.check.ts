import { describe as group, expect, it } from 'vite-plus/test'
import { labels, present } from './operand-callbacks.ts'

group("presents", () => {
  it("gives [1, 2]", async () => {
    expect(await (present)(...([[1, null, 2]] as const))).toEqual([1, 2])
  })
})

group("labelled", () => {
  it("gives ['n', 'n']", async () => {
    expect(await (labels)(...([[1, -1]] as const))).toEqual(['n', 'n'])
  })
})
