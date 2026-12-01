import { type Context, type Mutation, type Mutator, on, replace, text } from './mutator.ts'
import type { NodeOf } from '../utils/ast.ts'

// A call or `new` of Array loses its arguments, and an empty one gains an empty list.
const construction = (node: NodeOf<'CallExpression'> | NodeOf<'NewExpression'>, context: Context, prefix: string): Mutation[] => {
  if (text(context.source, node.callee) !== 'Array') return []
  return [replace(context, node, `${prefix}Array(${node.arguments.length ? '' : '[]'})`)]
}

const literal = on('ArrayExpression', (node, context) => [replace(context, node, node.elements.length ? '[]' : '["Stryker was here"]')])
const call = on('CallExpression', (node, context) => construction(node, context, ''))
const created = on('NewExpression', (node, context) => construction(node, context, 'new '))

// An array literal empties and an empty one gains an item.
export const arrayDeclaration: Mutator = { name: 'ArrayDeclaration', source: 'stryker', parts: [literal, call, created] }
