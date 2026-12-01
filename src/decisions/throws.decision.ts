import { type Node, tokenAt, type Visit, walk } from '../utils/ast.ts'
import type { Decide } from './decide.ts'

const throwingOperators: ReadonlySet<string> = new Set(['in', 'instanceof'])

// A `finally` holding its own `return` or `throw` overrides whatever its `try` was leaving with.
const overrides = (finalizer: Node): boolean => {
  let found = false
  walk(finalizer, ({ node, inFunction }) => {
    if (!inFunction && (node.type === 'ReturnStatement' || node.type === 'ThrowStatement')) found = true
  })
  return found
}

// The places a value can throw, and the try statements that catch or override a throw.
export const throws = ({ node }: Visit, { add, source, comments }: Decide): void => {
  switch (node.type) {
    case 'MemberExpression':
      return add('mayThrow', node.property.start, node, node)
    case 'CallExpression':
      return add('mayThrow', node.callee.end, node, node)
    case 'BinaryExpression':
      if (throwingOperators.has(node.operator)) add('mayThrow', tokenAt({ source, comments, token: node.operator, from: node.left.end, to: node.right.start }), node, node)
      return
    case 'TryStatement':
      if (node.handler) add('catch', node.handler.start, node.handler, node.block)
      if (node.finalizer && overrides(node.finalizer)) add('finallyOverride', node.finalizer.start, node.finalizer, node.finalizer)
      return
    // Last, so a node of any other type reaching it would add a throw no case expects.
    case 'NewExpression':
    case 'TaggedTemplateExpression':
    case 'ImportExpression':
      return add('mayThrow', node.start, node, node)
  }
}
