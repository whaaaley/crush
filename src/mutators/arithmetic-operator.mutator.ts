import { type Mutator, holdsText, on, splice } from './mutator.ts'

const arithmetic = new Map([
  ['+', '-'],
  ['-', '+'],
  ['*', '/'],
  ['/', '*'],
  ['%', '*'],
])

// A chain like `'a' + b + c` checks the operand beside the operator, so the string test reads the left side's right operand.
export const arithmeticOperator: Mutator = {
  name: 'ArithmeticOperator',
  source: 'stryker',
  parts: [
    on('BinaryExpression', (node, context) => {
      const swap = arithmetic.get(node.operator)
      const left = node.left.type === 'BinaryExpression' ? node.left.right : node.left
      if (!swap || holdsText(node.right) || holdsText(left)) return []
      return [splice(context, node, node.left.end, node.operator, swap)]
    }),
  ],
}
