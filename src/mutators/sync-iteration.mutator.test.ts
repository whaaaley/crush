import { describe, expect, it } from 'vite-plus/test'
import { forAwaitPattern } from './sync-iteration.mutator.ts'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a for await loop over two items turns plain, so a test must notice its items no longer being awaited', { meta: { steps: 3409 } }, () => {
    expect(mutantsOf('SyncIteration', 'const f = async () => {\n  for await (const x of [a, b]) seen.push(x)\n}')).toEqual(['const f = async () => {\n  for (const x of [a, b]) seen.push(x)\n}'])
  })

  it('a plain for...of is already synchronous', { meta: { steps: 1905 } }, () => {
    expect(mutantsOf('SyncIteration', 'for (const x of xs) f(x)')).toEqual([])
  })

  it('matches a for await at the start of a loop, and no plain for', { meta: { steps: 0 } }, () => {
    expect(['for await (const x of xs) f(x)', 'for  await(const x of xs) f(x)', 'for (const x of xs) f(x)', 'for (const awaited of xs) f(x)'].map((text) => forAwaitPattern.test(text))).toEqual([true, true, false, false])
  })
})
