import { describe, expect, it } from 'vite-plus/test'
import { replacementOf } from './number-literal.mutator.ts'
import { mutantsOf } from './mutators.testing.ts'

describe('replacements', () => {
  it('an integer one becomes zero', { meta: { steps: 2 } }, () => {
    expect(replacementOf(1)).toEqual('0')
  })

  it('any other integer grows by one', { meta: { steps: 2 } }, () => {
    expect(replacementOf(42)).toEqual('43')
  })

  it('a fraction becomes one', { meta: { steps: 1 } }, () => {
    expect(replacementOf(2.5)).toEqual('1')
  })
})

describe('mutants', () => {
  it('a number literal takes its replacement', { meta: { steps: 788 } }, () => {
    expect(mutantsOf('NumberLiteral', 'x = 42')).toEqual(['x = 43'])
  })

  it('a number naming a member stays', { meta: { steps: 1278 } }, () => {
    expect(mutantsOf('NumberLiteral', 'x = { 1: a }')).toEqual([])
  })

  it('a string literal is no number', { meta: { steps: 774 } }, () => {
    expect(mutantsOf('NumberLiteral', "x = 'a'")).toEqual([])
  })
})
