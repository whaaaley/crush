import { objectNameOf } from '../decisions/decide.ts'
import { type Mutator, inForkTest, on, replace } from './mutator.ts'

const numberCalls: ReadonlySet<string> = new Set(['Number', 'parseInt', 'parseFloat'])

// A number parse or a Math method answers NaN, except inside a fork test, where forcing the test already covers the odd answer.
export const oddNumber: Mutator = {
  name: 'OddNumber',
  source: 'cfg',
  parts: [
    on('CallExpression', (node, context) => {
      const isParse = node.callee.type === 'Identifier' && numberCalls.has(node.callee.name)
      const isMath = objectNameOf(node.callee) === 'Math' && node.callee.type === 'MemberExpression' && !node.callee.computed
      return (isParse || isMath) && !inForkTest(context) ? [replace(context, node, 'NaN')] : []
    }),
  ],
}
