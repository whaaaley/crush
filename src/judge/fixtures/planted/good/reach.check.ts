import { describe as group, expect, it } from 'vite-plus/test'
import { shout } from './reach.ts'

group("shouts", () => {
  it('a name is shouted in capitals', async () => {
    expect(await (shout)(...(['ada'] as const))).toEqual('ADA')
  })

  it('an empty name is refused', async () => {
    await expect(async () => (shout)(...([''] as const))).rejects.toThrow('name is required')
  })
})
