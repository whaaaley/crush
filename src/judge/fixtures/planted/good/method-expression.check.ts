import { describe as group, expect, it } from 'vite-plus/test'
import { shout } from './method-expression.ts'

group("shouts", () => {
  it('text is trimmed and shouted', async () => {
    expect(await (shout)(...([' hi '] as const))).toEqual('HI')
  })

  it('empty text shouts as empty', async () => {
    expect(await (shout)(...([''] as const))).toEqual('')
  })
})
