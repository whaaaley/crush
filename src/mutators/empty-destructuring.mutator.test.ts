import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a read object binding loses its value', { meta: { steps: 2374 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'const { a } = o; f(a)')).toEqual(['const { a } = {}; f(a)'])
  })

  it('a read array binding loses its value', { meta: { steps: 1977 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'const [a] = xs; f(a)')).toEqual(['const [a] = []; f(a)'])
  })

  it('a binding nothing reads changes nothing', { meta: { steps: 1532 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'const { a } = o')).toEqual([])
  })

  it('a default value names nothing bound', { meta: { steps: 2889 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'const { a = b } = o; f(b)')).toEqual([])
  })

  it('a renamed key names nothing bound', { meta: { steps: 2356 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'const { k: a } = o; f(k)')).toEqual([])
  })

  it('a private name in a default value names nothing bound', { meta: { steps: 5134 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'class C { #x = 1; m(o) { const { a = this.#x } = o; f(x) } }')).toEqual([])
  })

  it('a plain binding is no pattern', { meta: { steps: 1755 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'const a = o; f(a)')).toEqual([])
  })

  it('a pattern with no value has nothing to empty', { meta: { steps: 2356 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'for (const { a } of xs) f(a)')).toEqual([])
  })

  it('a binding read only outside its own function changes nothing', { meta: { steps: 3501 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'const g = () => { const { a } = o }; f(a)')).toEqual([])
  })

  it('a private name sharing a binding name is no read of it', { meta: { steps: 3999 } }, () => {
    expect(mutantsOf('EmptyDestructuring', 'class C { #a; m(o) { const { a } = o; return this.#a } }')).toEqual([])
  })
})
