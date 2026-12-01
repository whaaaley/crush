import { type Mutator, on, replace, text } from './mutator.ts'

// mutmut's augmented assignment mutant: `a += b` becomes `a = b`, so an accumulator no case checks survives.
export const plainAssignment: Mutator = {
  name: 'PlainAssignment',
  source: 'mutmut',
  parts: [on('AssignmentExpression', (node, context) => (node.operator === '=' ? [] : [replace(context, node, `${text(context.source, node.left)} = ${text(context.source, node.right)}`)]))],
}
