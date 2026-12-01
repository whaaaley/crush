import { describe, expect, it } from 'vite-plus/test'
import { mutatorNames } from './mutator.names.ts'
import { mutators } from './mutators.ts'

describe('mutatorNames', () => {
  it('names every wired mutator in the order the registry lists them', { meta: { steps: 0 } }, () => {
    expect(mutators.map(({ name }) => name)).toEqual([...mutatorNames])
  })
})
