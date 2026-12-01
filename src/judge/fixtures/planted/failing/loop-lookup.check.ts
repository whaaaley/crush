import { describe as group, expect, it } from 'vite-plus/test'
import { namesOf } from './loop-lookup.ts'

const customers = [{ id: 1, name: 'Bo' }, { id: 2, name: 'Ann' }]

group("names", () => {
  it("gives []", async () => {
    expect(await (namesOf)(...([[], customers] as const))).toEqual([])
  })

  it("gives ['Ann', '']", async () => {
    expect(await (namesOf)(...([[{ id: 1, customer: 2 }, { id: 2, customer: 9 }], customers] as const))).toEqual(['Ann', ''])
  })
})
