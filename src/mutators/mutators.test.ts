import { describe, expect, it } from 'vite-plus/test'
import { mutators } from './mutators.ts'

describe('mutators', () => {
  it('names every mutator once, so a site key names one mutator', { meta: { steps: 0 } }, () => {
    const names = mutators.map(({ name }) => name)
    expect(new Set(names).size).toEqual(names.length)
  })
})
