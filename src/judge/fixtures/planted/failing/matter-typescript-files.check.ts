import { describe as group, expect, it } from 'vite-plus/test'
import { branches, name } from './matter-typescript-files.ts'

group("counts", () => {
  it("gives 2", async () => {
    expect(await (branches)(...(['sample.ts', 'if (x) {}\nif (y) {}'] as const))).toEqual(2)
  })

  it("gives 0", async () => {
    expect(await (branches)(...(['sample.ts', 'const x = 1'] as const))).toEqual(0)
  })
})

group("names", () => {
  it("gives 'typescript files'", async () => {
    expect(await (name)(...([] as const))).toEqual('typescript files')
  })
})
