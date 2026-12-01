import { describe as group, expect, it } from 'vite-plus/test'
import { Label, show } from './matter-super.ts'

group("padded", () => {
  it("gives '0'", async () => {
    expect(await (show)(...([0] as const))).toEqual('0')
  })

  it("gives '7'", async () => {
    expect(await (show)(...([7] as const))).toEqual('7')
  })
})

group("plain", () => {
  it("gives '5'", async () => {
    expect(await ((value: number) => new Label().text(value))(...([5] as const))).toEqual('5')
  })
})
