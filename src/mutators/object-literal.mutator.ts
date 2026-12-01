import { type Mutator, on, replace } from './mutator.ts'

export const objectLiteral: Mutator = {
  name: 'ObjectLiteral',
  source: 'stryker',
  parts: [on('ObjectExpression', (node, context) => (node.properties.length ? [replace(context, node, '{}')] : []))],
}
