import { describe, expect, it } from 'vite-plus/test'
import { mutantsOf } from './mutators.testing.ts'

describe('mutants', () => {
  it('a compound assignment swaps its operator', { meta: { steps: 779 } }, () => {
    expect(mutantsOf('AssignmentOperator', 'x += 1')).toEqual(['x -= 1'])
  })

  it('a string added on is concatenation and stays', { meta: { steps: 753 } }, () => {
    expect(mutantsOf('AssignmentOperator', "x += 'a'")).toEqual([])
  })

  it('a logical assignment swaps even with a string', { meta: { steps: 860 } }, () => {
    expect(mutantsOf('AssignmentOperator', "x ??= 'a'")).toEqual(["x &&= 'a'"])
  })

  it('a plain assignment has no swap', { meta: { steps: 751 } }, () => {
    expect(mutantsOf('AssignmentOperator', 'x = 1')).toEqual([])
  })
})
