import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  describe(
    'regex',
    {
      meta: {
        justifies: [
          {
            id: "crush|src/mutators/regex.mutator.ts||1|typeof pattern !== 'string'",
            basis: 'ddf85eb02e22b86387b40a1768911934fd2f7eb58d0bcb6f6259b80701875bec',
            reason: 'a value that is no string gives patternsOf no pattern it can parse, which it answers with no mutants, so the check only narrows the type',
          },
          {
            id: 'crush|src/mutators/regex.mutator.ts||0|first = node',
            basis: '240619486c0e37df67d55b265e24f81d7b045a3e70c2ab5fd2feac06b99c2bed',
            reason: 'with no argument, the call itself is read for a pattern and holds none, as nothing does, so the default changes no mutant',
          },
          {
            id: "tell|src/mutators/regex.mutator.ts||0|''",
            basis: '7f90ce3e7727b86fdf89dddb3116957023507a0dfc18b6a1b161650a4b5066c6',
            reason: 'weapon-regex gives the same level 1 mutants for an empty flags string and for this one, on every pattern tried, so the flags handed here change no mutant',
          },
        ],
      },
    },
    () => {
      it('a regex literal takes each level 1 mutant', { meta: { steps: 781 } }, () => {
        expect(mutantsOf('Regex', 'x = /^a/g')).toEqual(['x = /a/g'])
      })
    },
  )

  it('the pattern handed to RegExp takes each level 1 mutant', { meta: { steps: 1361 } }, () => {
    expect(mutantsOf('Regex', "x = new RegExp('a+', 'g')")).toEqual(['x = new RegExp("a", \'g\')'])
  })

  it('RegExp with no pattern has no mutants', { meta: { steps: 1007 } }, () => {
    expect(mutantsOf('Regex', 'x = new RegExp()')).toEqual([])
  })

  it('RegExp handed a pattern it cannot read, as a variable, has no mutants', { meta: { steps: 1214 } }, () => {
    expect(mutantsOf('Regex', 'x = new RegExp(source)')).toEqual([])
  })

  it('a pattern that does not parse has no mutants', { meta: { steps: 1176 } }, () => {
    expect(mutantsOf('Regex', "x = new RegExp('(')")).toEqual([])
  })

  it('another constructor is no regex', { meta: { steps: 1172 } }, () => {
    expect(mutantsOf('Regex', "x = new Foo('a+')")).toEqual([])
  })
})
