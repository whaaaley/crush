import { describe as group, expect, it } from 'vite-plus/test'
import { fullName } from './operand-deletion.ts'

group("fullNames", () => {
  it("gives 'ab'", async () => {
    expect(await (fullName)(...(['a', 'b'] as const))).toEqual('ab')
  })

  it('an empty first name leaves the last', async () => {
    expect(await (fullName)(...(['', 'b'] as const))).toEqual('b')
  })

  it('an empty last name leaves the first', async () => {
    expect(await (fullName)(...(['a', ''] as const))).toEqual('a')
  })
})
