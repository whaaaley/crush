import { describe as group, expect, it } from 'vite-plus/test'
import { band } from './no-split.ts'

group("bands", () => {
  it('above a hundred is the upper band', async () => {
    expect(await (band)(...([101] as const))).toEqual(1)
  })

  it('far above a hundred is the upper band too', async () => {
    expect(await (band)(...([200] as const))).toEqual(1)
  })

  it('a hundred is the lower band', async () => {
    expect(await (band)(...([100] as const))).toEqual(-1)
  })

  it('far below a hundred is the lower band too', async () => {
    expect(await (band)(...([5] as const))).toEqual(-1)
  })

  it('zero is the lower band', async () => {
    expect(await (band)(...([0] as const))).toEqual(-1)
  })

  it('a negative number is the lower band', async () => {
    expect(await (band)(...([-5] as const))).toEqual(-1)
  })
})
