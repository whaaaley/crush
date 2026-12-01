import { describe as group, expect, it } from 'vite-plus/test'
import { label } from './disguised-logic-nested.ts'

group("labels", () => {
  it('both holding labels it both', async () => {
    expect(await (label)(...([true, true] as const))).toEqual('both true')
  })

  it('the first holding alone keeps it plain', async () => {
    expect(await (label)(...([true, false] as const))).toEqual('plain true')
  })

  it('the second holding alone keeps it plain', async () => {
    expect(await (label)(...([false, true] as const))).toEqual('plain false')
  })
})
