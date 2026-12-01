import { type Node, itemAt, walk } from '../utils/ast.ts'
import { type Mutator, on, replace } from './mutator.ts'

const functionTypes: ReadonlySet<string> = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])

// The names a pattern binds, its own identifiers outside any key or default value, beside every node the pattern holds.
const boundBy = (pattern: Node): { names: Set<string>; inside: Set<Node> } => {
  const names = new Set<string>()
  const inside = new Set<Node>()
  walk(pattern, ({ node, key }) => {
    inside.add(node)
    if (node.type === 'Identifier' && key !== 'key' && key !== 'right') names.add(node.name)
  })
  return { names, inside }
}

// An object binding's initializer becomes `{}` and an array binding's `[]`, but only where its function reads some bound name, since an unread binding changes nothing.
export const emptyDestructuring: Mutator = {
  name: 'EmptyDestructuring',
  source: 'cfg',
  parts: [
    on('VariableDeclarator', (node, context) => {
      const { id, init } = node
      // A plain name binds no name its own walk visits, so it is never read here.
      if (!init) return []
      const { names, inside } = boundBy(id)
      const scope = context.ancestors.findLast((ancestor) => functionTypes.has(ancestor.type)) ?? itemAt(context.ancestors, 0)
      let isRead = false
      walk(scope, ({ node: other }) => {
        if (other.type === 'Identifier' && names.has(other.name) && !inside.has(other)) isRead = true
      })
      return isRead ? [replace({ ...context, chain: null }, init, id.type === 'ObjectPattern' ? '{}' : '[]')] : []
    }),
  ],
}
