import { type Mutator, inForkTest, on, operandOf, replace } from './mutator.ts'

const literal = on('Literal', (node, context) => (typeof node.value === 'boolean' ? [replace(context, node, node.value ? 'false' : 'true')] : []))
const not = on('UnaryExpression', (node, context) => (node.operator !== '!' || inForkTest(context) ? [] : [replace(context, node, operandOf(context.source, node, '!', true))]))

// `true` and `false` swap, and `!x` drops its `!`, except inside a fork test, where the fork pass already forces it.
export const booleanLiteral: Mutator = { name: 'BooleanLiteral', source: 'stryker', parts: [literal, not] }
