import { type Mutator, joined, on, operandOf, replace } from './mutator.ts'

// `++` and `--` swap, except a for loop's own counter, the only node under an `update` key, which loop-once already runs at most once.
export const updateOperator: Mutator = {
  name: 'UpdateOperator',
  source: 'stryker',
  parts: [
    on('UpdateExpression', (node, context) => {
      if (context.key === 'update') return []
      const operand = operandOf(context.source, node, node.operator, node.prefix)
      const swap = node.operator === '++' ? '--' : '++'
      return [replace(context, node, node.prefix ? joined(swap, operand) : joined(operand, swap))]
    }),
  ],
}
