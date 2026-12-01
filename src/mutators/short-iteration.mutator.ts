import { leavesEarly } from '../decisions/loops.decision.ts'
import { type Mutator, on, replace, text } from './mutator.ts'

// A for...of walks its iterable without the first item, but only a loop that can leave early, since loop-once already covers one reading every item.
export const shortIteration: Mutator = {
  name: 'ShortIteration',
  source: 'cfg',
  parts: [on('ForOfStatement', (node, context) => (node.await || !leavesEarly(node.body) ? [] : [replace({ ...context, chain: null }, node.right, `[...${text(context.source, node.right)}].slice(1)`)]))],
}
