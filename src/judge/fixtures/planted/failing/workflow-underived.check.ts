import { describe as group, expect, it } from 'vite-plus/test'
import { double } from './workflow-underived.ts'

const doubledThenIgnored = (n: number) => {
  if (double(n) !== n * 2) throw new Error('double broke')
  return n + 1
}

group("reshaped", () => {
  it("gives 3", async () => {
    expect(await (doubledThenIgnored)(...([2] as const))).toEqual(3)
  })
})
