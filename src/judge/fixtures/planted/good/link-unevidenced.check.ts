import { describe as group, expect, it } from 'vite-plus/test'
import { gradeTwice } from './link-unevidenced.ts'

group("graded", () => {
  it('a score grades the same twice', async () => {
    expect(await (gradeTwice)(...([95] as const))).toEqual('AA')
  })

  it("gives 'BB'", async () => {
    expect(await (gradeTwice)(...([85] as const))).toEqual('BB')
  })

  it("gives 'CC'", async () => {
    expect(await (gradeTwice)(...([10] as const))).toEqual('CC')
  })

  it('a zero score grades lowest twice', async () => {
    expect(await (gradeTwice)(...([0] as const))).toEqual('CC')
  })

  it('a negative score grades lowest twice', async () => {
    expect(await (gradeTwice)(...([-5] as const))).toEqual('CC')
  })
})
