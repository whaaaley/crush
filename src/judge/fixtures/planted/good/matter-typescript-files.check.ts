import { describe as group, expect, it } from 'vite-plus/test'
import { hasBranch, name } from './matter-typescript-files.ts'

group("branches", () => {
  it('a file with an if has a branch', async () => {
    expect(await (hasBranch)(...(['sample.ts', 'if (x) {}\nif (y) {}'] as const))).toEqual(true)
  })

  it('a file without one has none', async () => {
    expect(await (hasBranch)(...(['sample.ts', 'const x = 1'] as const))).toEqual(false)
  })

  it('an empty file with no name has none', async () => {
    expect(await (hasBranch)(...(['', ''] as const))).toEqual(false)
  })
})

group("names", () => {
  it('the check names itself', async () => {
    expect(await (name)(...([] as const))).toEqual('typescript files')
  })
})
