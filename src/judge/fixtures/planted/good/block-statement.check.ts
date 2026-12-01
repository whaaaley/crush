import { describe as group, expect, it } from 'vite-plus/test'
import { tagged } from './block-statement.ts'

group("tags", () => {
  it('a list gets the tag added', async () => {
    expect(await (tagged)(...([[]] as const))).toEqual(['tag'])
  })

  it('a one-item list gets the tag after it', async () => {
    expect(await (tagged)(...([['a']] as const))).toEqual(['a', 'tag'])
  })

  it('a longer list gets the tag at its end', async () => {
    expect(await (tagged)(...([['a', 'b']] as const))).toEqual(['a', 'b', 'tag'])
  })
})
