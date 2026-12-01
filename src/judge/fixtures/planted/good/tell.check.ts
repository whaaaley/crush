import { describe as group, expect, it } from 'vite-plus/test'
import { parseStatus } from './tell.ts'

group("statuses", () => {
  it('no status reads pending', async () => {
    expect(await (parseStatus)(...([{}] as const))).toEqual('pending')
  })

  it('an error reads failed', async () => {
    expect(await (parseStatus)(...([{ status: 'error' }] as const))).toEqual('failed')
  })

  it('a failed status reads as failed', async () => {
    expect(await (parseStatus)(...([{ status: 'failed' }] as const))).toEqual('failed')
  })

  it('a done item held by a flag reads held', async () => {
    expect(await (parseStatus)(...([{ status: 'done', flags: ['x', 'hold'] }] as const))).toEqual('held')
  })

  it('a done item with flags reads review', async () => {
    expect(await (parseStatus)(...([{ status: 'done', flags: ['x'] }] as const))).toEqual('review')
  })

  it('a reviewed done item reads closed', async () => {
    expect(await (parseStatus)(...([{ status: 'done', reviewed: true }] as const))).toEqual('closed')
  })

  it('a reviewed done item with flags but no hold reads closed', async () => {
    expect(await (parseStatus)(...([{ status: 'done', flags: ['x'], reviewed: true }] as const))).toEqual('closed')
  })

  it('a done item without flags reads review', async () => {
    expect(await (parseStatus)(...([{ status: 'done' }] as const))).toEqual('review')
  })

  it('any other status reads open', async () => {
    expect(await (parseStatus)(...([{ status: 'new' }] as const))).toEqual('open')
  })
})
