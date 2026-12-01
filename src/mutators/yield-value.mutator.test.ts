import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a yielded value becomes undefined', { meta: { steps: 1231 } }, () => {
    expect(mutantsOf('YieldValue', 'function* g() { yield 1 }')).toEqual(['function* g() { yield undefined }'])
  })

  it('a bare yield stays', { meta: { steps: 1058 } }, () => {
    expect(mutantsOf('YieldValue', 'function* g() { yield }')).toEqual([])
  })

  it('a delegated yield stays', { meta: { steps: 1433 } }, () => {
    expect(mutantsOf('YieldValue', 'function* g() { yield* h() }')).toEqual([])
  })
})
