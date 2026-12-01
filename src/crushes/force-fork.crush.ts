import { ofType, tokenAt } from '../utils/ast.ts'
import type { Fork } from '../decisions/decisions.ts'
import { type Crush, forksFor, replaced, type Site } from './crush.ts'
import { type Fold, kept, keptBranch, keptLeft, keptRight, opensListed, removed, type Shape, sidesOf } from './fold.ts'
import { readsPlainly } from '../decisions/decide.ts'

const testKinds: ReadonlySet<string> = new Set(['if', 'ternary', 'while', 'doWhile', 'for'])
const writesOnTrue: ReadonlySet<string> = new Set(['&&', '&&='])

// What a test always answering one value leaves of its statement or expression: the branch it takes, or nothing.
// A loop always passing keeps its shape with `true` for its test, and a `for` or `do` never passing keeps its head or its one pass, so each of those only has its test replaced.
const testFold = (shape: Shape, decision: Fork, value: boolean): Fold | null => {
  const { node } = decision
  if (node.type === 'IfStatement') {
    const branch = value ? node.consequent : node.alternate
    return branch ? kept(shape, node, branch) : removed(shape, node)
  }

  if (node.type === 'ConditionalExpression') return keptBranch(shape, node, value ? node.consequent : node.alternate)
  return node.type === 'WhileStatement' && !value ? removed(shape, node) : null
}

// What a short-circuit leaves once it always runs its right side: the right alone after a left that only reads, else both in sequence.
const runsRight = (shape: Shape, decision: Fork): Fold => {
  const node = ofType(decision.node, 'LogicalExpression')
  if (readsPlainly(node.left) || node.left.type === 'Literal') return keptRight(shape, node)
  const { left, right } = sidesOf(shape, node)
  // A sequence left as a statement in a list opens with a semicolon, so its parenthesis never calls the line above.
  return {
    edits: [
      { start: node.start, end: node.start, text: opensListed(shape, node) ? ';(' : '(' },
      { start: left.end, end: right.start, text: ', ' },
      { start: node.end, end: node.end, text: ')' },
    ],
    dedents: [],
  }
}

// What a logical assignment leaves once it never writes, its target alone, or nothing where that is a whole statement reading a name; and once it always writes, a plain assignment.
const assignFold = (shape: Shape, decision: Fork, writes: boolean): Fold => {
  const node = ofType(decision.node, 'AssignmentExpression')
  const operatorAt = tokenAt({ source: shape.source, comments: shape.comments, token: node.operator, from: node.left.end, to: node.right.start })
  if (writes) return { edits: [{ start: operatorAt, end: operatorAt + node.operator.length, text: '=' }], dedents: [] }
  const { parent } = shape.placeOf(node)
  if (parent.type === 'ExpressionStatement' && readsPlainly(node.left)) return removed(shape, parent)
  return { edits: [{ start: node.left.end, end: node.end, text: '' }], dedents: [] }
}

// Forces a decision to one side, removing the other, and folds what the forced decision leaves.
// A test is forced to the opposite value, a test already written as that value removing nothing.
// A short-circuit keeps its left value: removing the side that runs its right leaves the left alone, and removing the other always runs the right after it.
// A logical assignment removing the side that writes never writes, and removing the other always writes, which settles `??` and `??=` by presence as `&&` and `||` by truth.
export const forceFork: Crush = {
  name: 'force-fork',
  decisionKinds: ['if', 'ternary', 'while', 'doWhile', 'for', 'short', 'logicalAssign'],
  sitesIn: ({ source, forks, shape }) => {
    return forksFor(forceFork, forks).flatMap((decision): Site[] => {
      const { probe } = decision
      if (testKinds.has(decision.kind)) {
        const written = source.slice(probe.start, probe.end)
        return [true, false].flatMap((value): Site[] => {
          if (written === String(value)) return []
          const site = replaced(decision, String(!value), value, probe, String(value))
          return [{ ...site, ...testFold(shape, decision, value) }]
        })
      }

      // The true side is the left holding; under && and &&= it runs the right, under the rest it keeps the left.
      const rightOnTrue = writesOnTrue.has(probe.operator)
      return [true, false].map((value): Site => {
        const takesRight = value === rightOnTrue
        if (decision.kind === 'logicalAssign') return Object.assign({ decision: decision.id, start: probe.start, end: probe.end, side: String(!value), forced: value }, assignFold(shape, decision, takesRight))
        // A short-circuit's site spans what its removal drops, so its question names it: the check on the left when the right always runs, the right when it never does.
        const node = ofType(decision.node, 'LogicalExpression')
        const dropped = takesRight ? node.left : node.right
        const fold = takesRight ? runsRight(shape, decision) : keptLeft(shape, node)
        return Object.assign({ decision: decision.id, start: dropped.start, end: dropped.end, side: String(!value), forced: value }, fold)
      })
    })
  },
}
