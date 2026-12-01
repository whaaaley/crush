import { type Mutator, on, splice } from './mutator.ts'

const equality = new Map([
  ['<', ['<=', '>=']],
  ['<=', ['<', '>']],
  ['>', ['>=', '<=']],
  ['>=', ['>', '<']],
  ['==', ['!=']],
  ['!=', ['==']],
  ['===', ['!==']],
  ['!==', ['===']],
])

export const equalityOperator: Mutator = {
  name: 'EqualityOperator',
  source: 'stryker',
  parts: [on('BinaryExpression', (node, context) => (equality.get(node.operator) ?? []).map((swap) => splice(context, node, node.left.end, node.operator, swap)))],
}
