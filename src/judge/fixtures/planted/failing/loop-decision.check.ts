import { describe as group, expect, it } from 'vite-plus/test'
import { labelsOf } from './loop-decision.ts'

group("labels", () => {
  it("gives ['1!', '2!']", async () => {
    expect(await (labelsOf)(...([[1, 2], true] as const))).toEqual(['1!', '2!'])
  })

  it("gives ['1']", async () => {
    expect(await (labelsOf)(...([[1], false] as const))).toEqual(['1'])
  })
})
