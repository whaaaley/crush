import { type Mutator, on, replace, text } from './mutator.ts'

// The operators whose result is built from both operands, so either operand alone is a different value of the same kind.
const deletable: ReadonlySet<string> = new Set(['+', '-', '*', '/', '%', '**', '&', '|', '^', '<<', '>>', '>>>'])

// Laurent et al.'s arithmetic operator deletion, each operand alone in place of the operation, which ArithmeticOperator's swap covers for neither a string concatenation nor a product.
export const operandDeletion: Mutator = {
  name: 'OperandDeletion',
  source: 'laurent',
  parts: [on('BinaryExpression', (node, context) => (deletable.has(node.operator) ? [replace(context, node, text(context.source, node.left)), replace(context, node, text(context.source, node.right))] : []))],
}
