import { type NodeOf, tokenAt } from '../utils/ast.ts'
import { valueAt } from '../utils/lookup.ts'
import { type Context, type Mutation, type Mutator, inForkTest, on, replace } from './mutator.ts'

const booleanOperators: ReadonlySet<string> = new Set(['!=', '!==', '&&', '<', '<=', '==', '===', '>', '>=', '||'])

// The other value repeats the whole test's mutant, so a `||` operand only goes false and a `&&` operand only goes true.
const operandValues: Record<string, string[]> = { '||': ['false'], '&&': ['true'], '??': ['true', 'false'] }

// A boolean expression is forced each way outside fork tests, which the fork pass forces itself.
const forced = (node: NodeOf<'BinaryExpression'> | NodeOf<'LogicalExpression'>, context: Context): Mutation[] => {
  if (!booleanOperators.has(node.operator) || inForkTest(context)) return []
  const { parent } = context
  const values = parent.type === 'LogicalExpression' ? valueAt(operandValues, parent.operator) : ['true', 'false']
  return values.map((value) => replace(context, node, value))
}

// A case's statements are removed from just after its colon, which a test holding a colon of its own sits before.
const emptied = on('SwitchCase', (node, { source, comments }) => {
  const last = node.consequent.at(-1)
  if (!last) return []
  const start = tokenAt({ source, comments, token: ':', from: node.test ? node.test.end : node.start, to: last.start }) + 1
  return [{ start, end: last.end, replacement: '', kind: 'statements' }]
})

// A `for` with no test gets `false` inserted between its semicolons, after any init holding a semicolon of its own.
const stopped = on('ForStatement', (node, { source, comments }) => {
  if (node.test) return []
  const at = tokenAt({ source, comments, token: ';', from: node.init ? node.init.end : node.start, to: node.body.start }) + 1
  return [{ start: at, end: at, replacement: 'false', kind: 'expression' }]
})

const binary = on('BinaryExpression', forced)
const logical = on('LogicalExpression', forced)

export const conditionalExpression: Mutator = {
  name: 'ConditionalExpression',
  source: 'stryker',
  parts: [emptied, stopped, binary, logical],
}
