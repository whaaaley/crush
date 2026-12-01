import { type Mutator, inForkTest, on, replace, text } from './mutator.ts'

// `await value` becomes `value`, except inside a fork test, where forcing the test already decides without the value.
export const awaitExpression: Mutator = {
  name: 'AwaitExpression',
  source: 'cfg',
  parts: [on('AwaitExpression', (node, context) => (inForkTest(context) ? [] : [replace(context, node, text(context.source, node.argument))]))],
}
