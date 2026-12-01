import { describe as group, expect, it } from 'vite-plus/test'
import { fee } from './matter-clamp.ts'

group("fees", () => {
  it("gives 20", async () => {
    expect(await (fee)(...([200] as const))).toEqual(20)
  })

  it("gives 5", async () => {
    expect(await (fee)(...([50] as const))).toEqual(5)
  })

  it('exactly 100 still pays the flat fee', async () => {
    expect(await (fee)(...([100] as const))).toEqual(5)
  })

  it('a zero amount pays the flat fee', async () => {
    expect(await (fee)(...([0] as const))).toEqual(5)
  })

  it('a negative amount pays the flat fee', async () => {
    expect(await (fee)(...([-10] as const))).toEqual(5)
  })

  it('one over 100 pays a tenth', async () => {
    expect(await (fee)(...([101] as const))).toEqual(10.100000000000001)
  })
})
