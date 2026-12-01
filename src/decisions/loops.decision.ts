import { type Node, type Visit, walk } from '../utils/ast.ts'
import { type Decide, probeOf } from './decide.ts'

const loopTypes: ReadonlySet<string> = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement', 'SwitchStatement'])

// A `for...of` left early by `break`, `return` or `throw` closes its iterator, which runs the iterator's `return`.
// An unlabeled `break` leaves the loop only when no loop or switch inside the body holds it.
const leaves = (node: Node, ancestors: readonly Node[]): boolean => {
  if (node.type === 'ReturnStatement' || node.type === 'ThrowStatement') return true
  return node.type === 'BreakStatement' && (node.label !== null || !ancestors.some((ancestor) => loopTypes.has(ancestor.type)))
}

// A walk visits only what is under its root, so a body that is itself the `break` is checked first.
export const leavesEarly = (body: Node): boolean => {
  let found = leaves(body, [])
  walk(body, ({ node, ancestors, inFunction }) => {
    if (!inFunction && leaves(node, ancestors)) found = true
  })
  return found
}

// The walks over an iterable or an object's keys: for...of, for...in, a spread and an array pattern.
export const loops = ({ node, parent }: Visit, { add }: Decide): void => {
  switch (node.type) {
    case 'ForOfStatement':
      // ESLint forks a `for...of` after its iterable, to binding its left side for a pass or to leaving the loop.
      add(node.await ? 'forAwait' : 'forOf', node.start, node, node.right, { node: node.left, side: true }, node.await ? undefined : probeOf('of', node.right, ''))
      add('iterate', node.right.start, node.right, node.right)
      if (leavesEarly(node.body)) add('iteratorClose', node.start, node, node.body)
      return
    case 'ForInStatement':
      return add('forIn', node.start, node, node.right, { node: node.left, side: true }, probeOf('in', node.right, ''))
    case 'SpreadElement':
      if (parent.type !== 'ObjectExpression') add('iterate', node.start, node, node)
      return
    case 'ArrayPattern':
      return add('iterate', node.start, node, node)
  }
}
