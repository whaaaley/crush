import { describe as group, expect, it } from 'vite-plus/test'
import { namesOf } from './loop-lookup.ts'

const customers = [{ id: 1, name: 'Bo' }, { id: 2, name: 'Ann' }]

group("names", () => {
  it('no orders name no one', async () => {
    expect(await (namesOf)(...([[], customers] as const))).toEqual([])
  })

  it('each order names its customer, or nobody for an unknown one', async () => {
    expect(await (namesOf)(...([[{ id: 1, customer: 2 }, { id: 2, customer: 9 }], customers] as const))).toEqual(['Ann', ''])
  })

  it('one order names its one customer', async () => {
    expect(await (namesOf)(...([[{ id: 1, customer: 1 }], [{ id: 1, name: 'Bo' }]] as const))).toEqual(['Bo'])
  })

  it('with no customers every order names nobody', async () => {
    expect(await (namesOf)(...([[{ id: 1, customer: 1 }], []] as const))).toEqual([''])
  })

  it('among several customers an order names its own', async () => {
    expect(await (namesOf)(...([[{ id: 1, customer: 3 }], [{ id: 1, name: 'Bo' }, { id: 2, name: 'Ann' }, { id: 3, name: 'Cy' }]] as const))).toEqual(['Cy'])
  })
})
