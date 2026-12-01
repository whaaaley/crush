import { describe, expect, it } from 'vite-plus/test'
import { compare } from './compare.ts'
import type { Mutant } from './normalize.ts'

const source = 'a < b && c'
const swapped = { mutator: 'EqualityOperator', start: 0, end: 5, replacement: 'a <= b' }
const forced = { mutator: 'ConditionalExpression', start: 0, end: 5, replacement: 'true' }
const emptied = { mutator: 'StringLiteral', start: 9, end: 10, replacement: '""' }

const equalSpans = (a: Mutant, b: Mutant): boolean => a.start === b.start && a.end === b.end

describe('compare', () => {
  it('matches a mutant both tools make', { meta: { steps: 515 } }, () => {
    expect(compare({ source, stryker: [swapped], crush: [swapped], fits: equalSpans })).toEqual({ matched: 1, onlyStryker: [], onlyCrush: [] })
  })

  it('matches a mutant both tools make by its text, even one whose code has no tree to compare', { meta: { steps: 379 } }, () => {
    const broken = { mutator: 'EqualityOperator', start: 0, end: 5, replacement: 'a <' }
    expect(compare({ source, stryker: [broken], crush: [broken], fits: equalSpans })).toEqual({ matched: 1, onlyStryker: [], onlyCrush: [] })
  })

  it('pairs mutants as a multiset, so a second copy on one side stays unmatched', { meta: { steps: 771 } }, () => {
    const { matched, onlyCrush } = compare({ source, stryker: [swapped], crush: [swapped, swapped], fits: equalSpans })
    expect([matched, onlyCrush.length]).toEqual([1, 1])
  })

  it("reports each side's unmatched mutants in source order", { meta: { steps: 524 } }, () => {
    const { onlyStryker, onlyCrush } = compare({ source, stryker: [emptied, forced], crush: [swapped], fits: equalSpans })
    expect([onlyStryker.map((edit) => edit.mutator), onlyCrush.map((edit) => edit.mutator)]).toEqual([['ConditionalExpression', 'StringLiteral'], ['EqualityOperator']])
  })

  it('matches mutants at overlapping spans that write the same tree, as Babel dropping parentheses precedence implies', { meta: { steps: 1364 } }, () => {
    const grouped = 'f((a / 5) * b)'
    const babel = { mutator: 'ArithmeticOperator', start: 2, end: 13, replacement: 'a / 5 / b' }
    const crush = { mutator: 'ArithmeticOperator', start: 2, end: 13, replacement: '(a / 5) / b' }
    expect(compare({ source: grouped, stryker: [babel], crush: [crush], fits: equalSpans }).matched).toBe(1)
  })

  it('keeps mutants at overlapping spans that write different trees apart', { meta: { steps: 1384 } }, () => {
    const grouped = 'f((a + b) * c)'
    const babel = { mutator: 'ArithmeticOperator', start: 2, end: 13, replacement: '(a + b) / c' }
    const crush = { mutator: 'ArithmeticOperator', start: 2, end: 13, replacement: 'a + b / c' }
    expect(compare({ source: grouped, stryker: [babel], crush: [crush], fits: equalSpans }).matched).toBe(0)
  })

  it('never pairs mutants making the same change over spans that do not fit, as an update widened by one character', { meta: { steps: 322 } }, () => {
    const update = 'i++;'
    const node = { mutator: 'UpdateOperator', start: 0, end: 3, replacement: 'i--' }
    const widened = { mutator: 'UpdateOperator', start: 0, end: 4, replacement: 'i--;' }
    expect(compare({ source: update, stryker: [node], crush: [widened], fits: equalSpans }).matched).toBe(0)
  })

  it('never matches the same change made by different mutators', { meta: { steps: 522 } }, () => {
    const renamed = { ...swapped, mutator: 'ConditionalExpression' }
    expect(compare({ source, stryker: [renamed], crush: [swapped], fits: equalSpans }).matched).toBe(0)
  })
})
