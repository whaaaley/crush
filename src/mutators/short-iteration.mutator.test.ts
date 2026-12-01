import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a loop that can leave early skips its first item', { meta: { steps: 2045 } }, () => {
    expect(mutantsOf('ShortIteration', 'for (const x of xs) { if (x) break }')).toEqual(['for (const x of [...xs].slice(1)) { if (x) break }'])
  })

  it('a loop reading every item is left to loop-once', { meta: { steps: 1990 } }, () => {
    expect(mutantsOf('ShortIteration', 'for (const x of xs) f(x)')).toEqual([])
  })

  it('a for await stays', { meta: { steps: 2476 } }, () => {
    expect(mutantsOf('ShortIteration', 'async () => { for await (const x of xs) { if (x) break } }')).toEqual([])
  })
})
