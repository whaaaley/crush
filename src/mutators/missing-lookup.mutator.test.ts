import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a lookup finds nothing', { meta: { steps: 1460 } }, () => {
    expect(mutantsOf('MissingLookup', 'x = m.get(k)')).toEqual(['x = undefined'])
  })

  it("a lookup feeding ?? is the fork pass's", { meta: { steps: 1817 } }, () => {
    expect(mutantsOf('MissingLookup', 'x = m.get(k) ?? 0')).toEqual([])
  })

  it('a lookup on the right of ?? still finds nothing', { meta: { steps: 1870 } }, () => {
    expect(mutantsOf('MissingLookup', 'x = a ?? m.get(k)')).toEqual(['x = a ?? undefined'])
  })

  it('a plain call is no lookup', { meta: { steps: 1170 } }, () => {
    expect(mutantsOf('MissingLookup', 'x = get(k)')).toEqual([])
  })

  it('a lookup feeding || still finds nothing', { meta: { steps: 1821 } }, () => {
    expect(mutantsOf('MissingLookup', 'x = m.get(k) || 0')).toEqual(['x = undefined || 0'])
  })
})
