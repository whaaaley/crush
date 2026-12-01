import { describe, expect, it } from 'vite-plus/test'
import { type Node, ofType } from '../utils/ast.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { itemAt } from '../utils/lookup.ts'
import { objectNameOf, parameterNamesOf, probeOf, propertyNameOf, readsPlainly } from './decide.ts'

// The expression a one-statement source holds.
const expressionOf = (source: string): Node => ofType(itemAt(parsedOf(source, 'a.ts').program.body, 0), 'ExpressionStatement').expression

describe('probeOf', () => {
  it('probes the whole span as its left part, with an empty right part at its end', { meta: { steps: 0 } }, () => {
    expect(probeOf('', { start: 2, end: 9 }, 'd')).toEqual({ start: 2, end: 9, operator: '', leftStart: 2, leftEnd: 9, rightStart: 9, rightEnd: 9, discriminant: 'd', reference: null })
  })
})

describe('readsPlainly', () => {
  it('reads a name, this, and a chain of plain members plainly, and neither a call nor a computed key', { meta: { steps: 61 } }, () => {
    expect(['a', 'this', 'a.b?.c', 'a().b', 'a[k]'].map((source) => readsPlainly(expressionOf(source)))).toEqual([true, true, true, false, false])
  })
})

describe('propertyNameOf', () => {
  it('names the plain property a call is made on, and nothing for a computed one', { meta: { steps: 21 } }, () => {
    expect(['a.map', 'a[k]', 'f'].map((source) => propertyNameOf(expressionOf(source)))).toEqual(['map', '', ''])
  })
})

describe('objectNameOf', () => {
  it('names the variable a member is read off, and nothing for a deeper chain', { meta: { steps: 20 } }, () => {
    expect(['Math.floor', 'a.b.c', 'f'].map((source) => objectNameOf(expressionOf(source)))).toEqual(['Math', '', ''])
  })
})

describe('parameterNamesOf', () => {
  it("names what a function's parameters bind, leaving out property keys and default values", { meta: { steps: 181 } }, () => {
    expect([...parameterNamesOf(expressionOf('(a, { b: c }, d = e) => a'))]).toEqual(['a', 'c', 'd'])
  })
})
