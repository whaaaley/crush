import { type Mutator, inForkTest, on, replace } from './mutator.ts'

// A `#x in o` check answers true, except inside a fork test, where the fork pass already forces it; only `in` takes a private name on its left.
export const privateBrand: Mutator = {
  name: 'PrivateBrand',
  source: 'cfg',
  parts: [on('BinaryExpression', (node, context) => (node.left.type !== 'PrivateIdentifier' || inForkTest(context) ? [] : [replace(context, node, 'true')]))],
}
