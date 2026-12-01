import { describe as group, expect, it } from 'vite-plus/test'
import { twice } from './power-operator.ts'

group("twices", () => {
  it("gives 2", async () => {
    expect(await (twice)(...([2] as const))).toEqual(2)
  })
})
