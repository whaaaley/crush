import { describe as group, expect, it } from 'vite-plus/test'
import { padded } from './number-literal.ts'

group("paddings", () => {
  it('a short text pads to three characters', async () => {
    expect(await (padded)(...(['ab'] as const))).toEqual(' ab')
  })

  it('an empty text pads to three spaces', async () => {
    expect(await (padded)(...([''] as const))).toEqual('   ')
  })
})
