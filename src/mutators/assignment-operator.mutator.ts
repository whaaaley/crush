import { type Mutator, holdsText, on, splice } from './mutator.ts'

const assignment = new Map([
  ['+=', '-='],
  ['-=', '+='],
  ['*=', '/='],
  ['/=', '*='],
  ['%=', '*='],
  ['<<=', '>>='],
  ['>>=', '<<='],
  ['&=', '|='],
  ['|=', '&='],
  ['&&=', '||='],
  ['||=', '&&='],
  ['??=', '&&='],
])
const textAssignments: ReadonlySet<string> = new Set(['&&=', '||=', '??='])

// A string on the right of an arithmetic assignment is concatenation, so only the logical assignments swap there.
export const assignmentOperator: Mutator = {
  name: 'AssignmentOperator',
  source: 'stryker',
  parts: [
    on('AssignmentExpression', (node, context) => {
      const swap = assignment.get(node.operator)
      if (!swap || (holdsText(node.right) && !textAssignments.has(node.operator))) return []
      return [splice(context, node, node.left.end, node.operator, swap)]
    }),
  ],
}
