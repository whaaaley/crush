import { describe as group, expect, it } from 'vite-plus/test'
import { bucket } from './reach-recheck.ts'

group("buckets", () => {
  it("gives 'big'", async () => {
    expect(await (bucket)(...([11] as const))).toEqual('big')
  })

  it("gives 'small'", async () => {
    expect(await (bucket)(...([3] as const))).toEqual('small')
  })

  it("gives 'small'", async () => {
    expect(await (bucket)(...([10] as const))).toEqual('small')
  })
})
