import { describe as group, expect, it } from 'vite-plus/test'
import { labelOf } from './matter-fallback.ts'

group("labels", () => {
  it('a name labels itself', async () => {
    expect(await (labelOf)(...(['Bo'] as const))).toEqual('Bo')
  })

  it('an empty name labels as anonymous', async () => {
    expect(await (labelOf)(...([''] as const))).toEqual('anonymous')
  })
})
