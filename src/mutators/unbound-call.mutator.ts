import { type Mutator, on, replace, text } from './mutator.ts'

// A method called without its receiver, so a case must notice `this` going missing.
export const unboundCall: Mutator = {
  name: 'UnboundCall',
  source: 'cfg',
  parts: [
    on('CallExpression', (node, context) => {
      const { callee } = node
      if (callee.type !== 'MemberExpression' || callee.computed) return []
      return [replace(context, node, `(0, ${text(context.source, callee)})${context.source.slice(callee.end, node.end)}`)]
    }),
  ],
}
