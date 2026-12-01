import { describe as group, expect, it } from 'vite-plus/test'
import { describe } from './constant.ts'

group("codes", () => {
  it('A is early', async () => {
    expect(await (describe)(...(['A'] as const))).toEqual('early')
  })

  it('B is early', async () => {
    expect(await (describe)(...(['B'] as const))).toEqual('early')
  })

  it('any other code is late', async () => {
    expect(await (describe)(...(['C'] as const))).toEqual('late')
  })

  it('an empty code is late', async () => {
    expect(await (describe)(...([''] as const))).toEqual('late')
  })
})
