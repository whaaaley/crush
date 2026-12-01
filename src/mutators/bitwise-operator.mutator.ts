import type { NodeOf } from '../utils/ast.ts'
import { type Context, type Mutation, type Mutator, on, splice } from './mutator.ts'

// PIT's MATH swaps for the bitwise and shift operators, which StrykerJS mutates only in their compound assignments.
const bitwise = new Map([
  ['&', '|'],
  ['|', '&'],
  ['^', '&'],
  ['<<', '>>'],
  ['>>', '<<'],
  ['>>>', '<<'],
  ['^=', '&='],
  ['>>>=', '<<='],
])

const swapped = (node: NodeOf<'BinaryExpression'> | NodeOf<'AssignmentExpression'>, context: Context): Mutation[] => {
  const swap = bitwise.get(node.operator)
  return swap ? [splice(context, node, node.left.end, node.operator, swap)] : []
}

const binary = on('BinaryExpression', swapped)
const assignment = on('AssignmentExpression', swapped)

export const bitwiseOperator: Mutator = { name: 'BitwiseOperator', source: 'pit', parts: [binary, assignment] }
