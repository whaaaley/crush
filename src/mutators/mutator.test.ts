import { describe, expect, it } from 'vite-plus/test'
import { type Node, ofType } from '../utils/ast.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { itemAt } from '../utils/lookup.ts'
import { groupedBooleanReplacements, groupedOf, holdsText, joined, operandOf, statement, text } from './mutator.ts'

// The expression a one-statement source holds.
const expressionOf = (source: string): Node => ofType(itemAt(parsedOf(source, 'a.ts').program.body, 0), 'ExpressionStatement').expression

describe('groupedOf', () => {
  it('wraps a replacement in parentheses, as the grouped booleans are', { meta: { steps: 0 } }, () => {
    expect([groupedOf('a + b'), [...groupedBooleanReplacements]]).toEqual(['(a + b)', ['(true)', '(false)']])
  })
})

describe('joined', () => {
  it('spaces two pieces only where their touching characters would fuse into one token', { meta: { steps: 25 } }, () => {
    expect([joined('a -', '-b'), joined('a +', '+b'), joined('a /', '/b'), joined('a /', '*b'), joined('a -', 'b')]).toEqual(['a - -b', 'a + +b', 'a / /b', 'a / *b', 'a -b'])
  })
})

describe('text', () => {
  it("gives a node's own source", { meta: { steps: 5 } }, () => {
    const source = 'x = a + b'
    const sum = ofType(expressionOf(source), 'AssignmentExpression').right
    expect(text(source, sum)).toEqual('a + b')
  })
})

describe('operandOf', () => {
  it('gives a prefix operand after its operator and a postfix one before it, parentheses kept', { meta: { steps: 10 } }, () => {
    expect([operandOf('-(a)', expressionOf('-(a)'), '-', true), operandOf('a++', expressionOf('a++'), '++', false)]).toEqual(['(a)', 'a'])
  })
})

describe('statement', () => {
  it("replaces a node's span whole as statements", { meta: { steps: 4 } }, () => {
    expect(statement(expressionOf('f()'), '')).toEqual({ start: 0, end: 3, replacement: '', kind: 'statements' })
  })
})

describe('holdsText', () => {
  it('takes a template or a string literal as text, and no other literal', { meta: { steps: 23 } }, () => {
    expect(['`a`', "'a'", '1', 'a'].map((source) => holdsText(expressionOf(source)))).toEqual([true, true, false, false])
  })
})
