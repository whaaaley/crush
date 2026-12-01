import { decidesPerItem } from '../decisions/forks.decision.ts'
import type { Node } from '../utils/ast.ts'
import { type Mutator, on, replace } from './mutator.ts'

const isUndefined = (node: Node): boolean => node.type === 'Identifier' && node.name === 'undefined'

// The body alone becomes `undefined`, so only the cases calling the arrow reach it.
// A per-item callback is left to the callback crush, which forces its answer each way, and a body already `undefined` has nothing to change.
export const arrowFunction: Mutator = {
  name: 'ArrowFunction',
  source: 'stryker',
  parts: [on('ArrowFunctionExpression', (node, context) => (!node.expression || decidesPerItem(context.parent) || isUndefined(node.body) ? [] : [replace({ ...context, chain: null }, node.body, 'undefined')]))],
}
