import { describe as group, expect, it } from 'vite-plus/test'
import { startsWithA } from './regex.ts'

group("starts", () => {
  it('text starting with a matches', async () => {
    expect(await (startsWithA)(...(['abc'] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (startsWithA)(...(['bca'] as const))).toEqual(false)
  })

  it('empty text does not start with a', async () => {
    expect(await (startsWithA)(...([''] as const))).toEqual(false)
  })
})
