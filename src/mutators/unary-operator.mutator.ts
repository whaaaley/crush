import { type Mutator, joined, on, operandOf, replace } from './mutator.ts'

const unary = new Map([
  ['+', '-'],
  ['-', '+'],
  ['~', ''],
])

export const unaryOperator: Mutator = {
  name: 'UnaryOperator',
  source: 'stryker',
  parts: [
    on('UnaryExpression', (node, context) => {
      const swap = unary.get(node.operator)
      if (swap === undefined) return []
      return [replace(context, node, joined(swap, operandOf(context.source, node, node.operator, true)))]
    }),
  ],
}
