import { describe, expect, it } from 'vite-plus/test'
import { entryAt, itemAt, present, valueAt } from './lookup.ts'

describe('items', () => {
  it('preserves a zero item', { meta: { steps: 1 } }, () => {
    expect(itemAt([0], 0)).toEqual(0)
  })

  it('reads an item at a positive index', { meta: { steps: 1 } }, () => {
    expect(itemAt([4, 7], 1)).toEqual(7)
  })

  it('refuses a negative index', { meta: { steps: 1 } }, async () => {
    await expect(async () => itemAt([4], -1)).rejects.toThrow('no item at -1 of 1')
  })
})

describe('entries', () => {
  it('preserves a zero map value', { meta: { steps: 1 } }, () => {
    expect(entryAt(new Map([['a', 0]]), 'a', 'the a')).toEqual(0)
  })

  it('refuses a key the map lacks, naming what it stands for', { meta: { steps: 1 } }, async () => {
    await expect(async () => entryAt(new Map<string, number>(), 'b', '')).rejects.toThrow('no entry for ')
  })
})

describe('values', () => {
  it('refuses a key inherited from the record prototype', { meta: { steps: 2 } }, async () => {
    await expect(async () => valueAt({}, 'toString')).rejects.toThrow('no value under toString')
  })

  it('preserves a zero record value', { meta: { steps: 2 } }, () => {
    expect(valueAt({ '': 0 }, '')).toEqual(0)
  })
})

describe('presents', () => {
  it('preserves false as a set value', { meta: { steps: 3 } }, () => {
    expect(present(false)).toEqual(false)
  })

  it("gives ''", { meta: { steps: 3 } }, () => {
    expect(present('')).toEqual('')
  })

  it('refuses null', { meta: { steps: 2 } }, async () => {
    await expect(async () => present(null)).rejects.toThrow('no value where one was known to be set')
  })

  it('refuses undefined', { meta: { steps: 3 } }, async () => {
    await expect(async () => present(undefined)).rejects.toThrow('no value where one was known to be set')
  })
})
