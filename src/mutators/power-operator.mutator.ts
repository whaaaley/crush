import type { NodeOf } from '../utils/ast.ts'
import { type Context, type Mutation, type Mutator, on, splice } from './mutator.ts'

// mutmut's power swap, `a ** b` to `a * b` and `a **= b` to `a *= b`, which StrykerJS leaves out.
const power = new Map([
  ['**', '*'],
  ['**=', '*='],
])

const swapped = (node: NodeOf<'BinaryExpression'> | NodeOf<'AssignmentExpression'>, context: Context): Mutation[] => {
  const swap = power.get(node.operator)
  return swap ? [splice(context, node, node.left.end, node.operator, swap)] : []
}

const binary = on('BinaryExpression', swapped)
const assignment = on('AssignmentExpression', swapped)

export const powerOperator: Mutator = { name: 'PowerOperator', source: 'mutmut', parts: [binary, assignment] }
