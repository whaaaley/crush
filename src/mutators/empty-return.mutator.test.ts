import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a returned number empties', { meta: { steps: 1680 } }, () => {
    expect(mutantsOf('EmptyReturn', 'const f = (): number => { return a }')).toEqual(['const f = (): number => { return 0 }'])
  })

  it('an arrow returning a boolean takes both values', { meta: { steps: 1315 } }, () => {
    expect(mutantsOf('EmptyReturn', 'const f = (): boolean => a')).toEqual(['const f = (): boolean => true', 'const f = (): boolean => false'])
  })

  it('a return in a fork side is left to force-fork', { meta: { steps: 2550 } }, () => {
    expect(mutantsOf('EmptyReturn', 'const f = (): string => { if (a) return b; return c }')).toEqual(["const f = (): string => { if (a) return b; return '' }"])
  })

  it('an arrow returning a list empties', { meta: { steps: 1408 } }, () => {
    expect(mutantsOf('EmptyReturn', 'const f = (): string[] => xs')).toEqual(['const f = (): string[] => []'])
  })

  it('an unannotated function has no empty value', { meta: { steps: 1065 } }, () => {
    expect(mutantsOf('EmptyReturn', 'const f = () => a')).toEqual([])
  })

  it('a bare return has nothing to empty', { meta: { steps: 1527 } }, () => {
    expect(mutantsOf('EmptyReturn', 'const f = (): number[] => { return }')).toEqual([])
  })

  it('a parameter default is no arrow body', { meta: { steps: 1860 } }, () => {
    expect(mutantsOf('EmptyReturn', 'const f = (x = 1): number => x')).toEqual(['const f = (x = 1): number => 0'])
  })
})
