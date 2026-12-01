import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a string concatenation becomes each operand alone, which ArithmeticOperator leaves alone', { meta: { steps: 1557 } }, () => {
    expect(mutantsOf('OperandDeletion', "const id = (s) => 'id-' + s")).toEqual(["const id = (s) => 'id-'", 'const id = (s) => s'])
  })

  it('a product becomes each operand alone', { meta: { steps: 1232 } }, () => {
    expect(mutantsOf('OperandDeletion', 'x = a * b')).toEqual(['x = a', 'x = b'])
  })

  it('a comparison keeps both operands', { meta: { steps: 1210 } }, () => {
    expect(mutantsOf('OperandDeletion', 'x = a < b')).toEqual([])
  })
})
