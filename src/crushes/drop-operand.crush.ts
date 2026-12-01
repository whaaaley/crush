import { type Node, ofType } from '../utils/ast.ts'
import { type Crush, forksFor, type Site } from './crush.ts'
import { keptLeft, keptRight } from './fold.ts'

// Each part of a test's chain beside the value that leaves the chain unchanged when it is dropped: true under `&&`, false under `||`.
// A `??` is no link of the chain, and nothing inside one is an operand, so its parts never meet an operand decision.
const neutralsOf = (node: Node, into: Map<Node, boolean>): void => {
  if (node.type !== 'LogicalExpression') return
  for (const side of [node.left, node.right]) {
    into.set(side, node.operator === '&&')
    neutralsOf(side, into)
  }
}

// Drops one operand of a test's && or || chain, forcing it to the value that leaves the chain unchanged, which leaves the link's other side alone.
export const dropOperand: Crush = {
  name: 'drop-operand',
  decisionKinds: ['if', 'ternary', 'while', 'doWhile', 'for', 'callback'],
  sitesIn: ({ forks, shape }) => {
    const neutrals = new Map<Node, boolean>()
    // A callback's test is its body, which a braced body splits into nothing.
    for (const decision of forksFor(dropOperand, forks)) {
      const { node } = decision
      const tested = decision.kind === 'callback' ? (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression' ? node.body : null) : 'test' in node ? node.test : null
      if (tested) neutralsOf(tested, neutrals)
    }
    return forks.flatMap((decision): Site[] => {
      const neutral = decision.kind === 'operand' ? neutrals.get(decision.node) : undefined
      if (neutral === undefined) return []
      const { start, end } = decision.node
      const link = ofType(shape.placeOf(decision.node).parent, 'LogicalExpression')
      const fold = link.left === decision.node ? keptRight(shape, link) : keptLeft(shape, link)
      return [{ decision: decision.id, start, end, side: String(neutral), forced: neutral, ...fold }]
    })
  },
}
