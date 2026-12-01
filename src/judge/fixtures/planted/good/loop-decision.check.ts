import { describe as group, expect, it } from 'vite-plus/test'
import { labelsOf } from './loop-decision.ts'

group("labels", () => {
  it('a loud list marks every item, decided once', async () => {
    expect(await (labelsOf)(...([[1, 2], true] as const))).toEqual(['1!', '2!'])
  })

  it('a quiet item is unmarked', async () => {
    expect(await (labelsOf)(...([[1], false] as const))).toEqual(['1'])
  })

  it('no items label nothing', async () => {
    expect(await (labelsOf)(...([[], true] as const))).toEqual([])
  })
})
