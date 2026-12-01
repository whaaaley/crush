import { describe as group, expect, it } from 'vite-plus/test'
import { statusOf } from './side-effect.ts'

group("statuses", () => {
  it("gives 200", async () => {
    expect(await (statusOf)(...(['http://example.com'] as const))).toEqual(200)
  })
})
