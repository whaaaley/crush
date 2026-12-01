import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('an operator swap skips the operator a comment before it writes', { meta: { steps: 1222 } }, () => {
    expect(mutantsOf('ArithmeticOperator', 'x = a /* - */ - b')).toEqual(['x = a /* - */ + b'])
  })

  it('arithmetic swaps its operator', { meta: { steps: 1210 } }, () => {
    expect(mutantsOf('ArithmeticOperator', 'x = a % b')).toEqual(['x = a * b'])
  })

  it('an arithmetic swap keeps a space where it would join the operand after it', { meta: { steps: 1479 } }, () => {
    expect(mutantsOf('ArithmeticOperator', 'x = ++c+--a')).toEqual(['x = ++c- --a'])
  })

  it('an arithmetic swap keeps a space where it would join the operand before it', { meta: { steps: 1344 } }, () => {
    expect(mutantsOf('ArithmeticOperator', 'x = a--+b')).toEqual(['x = a-- -b'])
  })

  it('arithmetic beside a string is concatenation and stays', { meta: { steps: 1141 } }, () => {
    expect(mutantsOf('ArithmeticOperator', "x = 'a' + b")).toEqual([])
  })

  it('a chain reads the operand beside the operator, not the leftmost', { meta: { steps: 1534 } }, () => {
    expect(mutantsOf('ArithmeticOperator', "x = a + 'b' + c")).toEqual([])
  })

  it('an operator with no swap stays', { meta: { steps: 1177 } }, () => {
    expect(mutantsOf('ArithmeticOperator', 'x = a ** b')).toEqual([])
  })

  it('arithmetic with a string on the right is concatenation and stays', { meta: { steps: 1138 } }, () => {
    expect(mutantsOf('ArithmeticOperator', "x = a + 'b'")).toEqual([])
  })

  it('arithmetic beside a template is concatenation and stays', { meta: { steps: 1320 } }, () => {
    expect(mutantsOf('ArithmeticOperator', 'x = a + `b`')).toEqual([])
  })
})
