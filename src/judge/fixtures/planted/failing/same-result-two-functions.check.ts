import { describe as group, expect, it } from 'vite-plus/test'
import { isAdult, safeUpper } from './same-result-two-functions.ts'

group("adults", () => {
  it("gives true", async () => {
    expect(await (isAdult)(...([18] as const))).toEqual(true)
  })

  it("gives false", async () => {
    expect(await (isAdult)(...([17] as const))).toEqual(false)
  })
})

group("uppers", () => {
  it("gives ''", async () => {
    expect(await (safeUpper)(...([null] as const))).toEqual('')
  })

  it("gives ''", async () => {
    expect(await (safeUpper)(...([''] as const))).toEqual('')
  })

  it("gives 'AB'", async () => {
    expect(await (safeUpper)(...(['ab'] as const))).toEqual('AB')
  })
})
