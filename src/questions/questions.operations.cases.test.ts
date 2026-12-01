import { describe, expect, it } from 'vite-plus/test'
import { questionsOf, quote } from './questions.operations.ts'
import type { QuestionOutput } from './questions.schema.ts'

const item = { kind: 'tell' as const, file: 'src/a.ts', function: 'f', code: 'a > 1', replacement: 'a >= 1' }

const tellF = (occurrence: number): QuestionOutput => ({ id: `tell|src/a.ts|f|${occurrence}|a > 1`, kind: 'tell' as const, ask: 'Can any input tell `a > 1` from `a >= 1` in `f`?', answers: ['yes: add that input', 'no: use `a >= 1`'] })

describe('asked', () => {
  it('a site nothing holds up asks to be crushed, naming its function', { meta: { steps: 14 } }, () => {
    expect(questionsOf([{ kind: 'crush', file: 'src/a.ts', function: 'f', code: 'if (a)', replacement: '' }])).toEqual([
      { id: 'crush|src/a.ts|f|0|if (a)', kind: 'crush', ask: 'No test fails without `if (a)` in `f`. Remove it?', answers: ['yes: remove it', 'no: add a test that fails without it'] },
    ])
  })

  it('code outside any function is asked of the module', { meta: { steps: 10 } }, () => {
    expect(questionsOf([{ kind: 'reach', file: 'src/a.ts', function: '', code: 'g()', replacement: '' }])).toEqual([
      { id: 'reach|src/a.ts||0|g()', kind: 'reach', ask: 'Can any input run `g()` in the module?', answers: ['yes: add that input', 'no: delete it'] },
    ])
  })

  it('an unpinned outcome asks what its function should give', { meta: { steps: 14 } }, () => {
    expect(questionsOf([{ kind: 'behavior', file: 'src/a.ts', function: 'f', code: 'return b', replacement: '' }])).toEqual([
      { id: 'behavior|src/a.ts|f|0|return b', kind: 'behavior', ask: 'What should `f` give at `return b`?', answers: ['yes: add a case answering this question with its output', 'no: remove that outcome'] },
    ])
  })

  it('the same code written again in one function counts up its occurrence, and in another function starts again', { meta: { steps: 92 } }, () => {
    expect(questionsOf([item, item, item, { ...item, function: 'g' }])).toEqual([
      tellF(0),
      tellF(1),
      tellF(2),
      { id: 'tell|src/a.ts|g|0|a > 1', kind: 'tell', ask: 'Can any input tell `a > 1` from `a >= 1` in `g`?', answers: ['yes: add that input', 'no: use `a >= 1`'] },
    ])
  })

  it('no open item asks nothing', { meta: { steps: 0 } }, () => {
    expect(questionsOf([])).toEqual([])
  })
})

describe('quoted', () => {
  it('empty code reads as an empty fence', { meta: { steps: 4 } }, () => {
    expect(quote('')).toEqual('``')
  })

  it('code holding a backtick run is fenced by one more', { meta: { steps: 4 } }, () => {
    expect(quote('a `b` c')).toEqual('``a `b` c``')
  })

  it('code starting with a backtick is padded', { meta: { steps: 3 } }, () => {
    expect(quote('`a')).toEqual('`` `a ``')
  })

  it('code ending with a backtick is padded', { meta: { steps: 4 } }, () => {
    expect(quote('a`')).toEqual('`` a` ``')
  })

  it('code across lines reads on one line, trimmed', { meta: { steps: 4 } }, () => {
    expect(quote('\n{\n  a()\n}\n')).toEqual('`{ a() }`')
  })
})
