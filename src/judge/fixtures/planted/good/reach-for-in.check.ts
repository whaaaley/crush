import { describe as group, expect, it } from 'vite-plus/test'
import { firstKey } from './reach-for-in.ts'

group("keys", () => {
  it('an empty record has no first key', async () => {
    expect(await (firstKey)(...([{}] as const))).toEqual('')
  })

  it('a record gives its first key', async () => {
    expect(await (firstKey)(...([{ a: 1 }] as const))).toEqual('a')
  })
})
