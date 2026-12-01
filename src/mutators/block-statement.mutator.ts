import { itemAt, ofType } from '../utils/ast.ts'
import { type Mutator, on, text } from './mutator.ts'

// Matches a `super(...)` call.
const superCallPattern = /\bsuper\s*\(/

const sideParents: ReadonlySet<string> = new Set(['IfStatement', 'WhileStatement', 'DoWhileStatement', 'ForStatement', 'ForOfStatement', 'ForInStatement'])

// A block empties, except a fork side's block, which force-fork removes whole, and a constructor whose `super()` must stay first.
// A block holding only directives, as `'use strict'`, reads as empty, as Babel keeps directives apart from the body Stryker checks.
// TypeScript emits parameter properties and field initializers right after `super()`, so that call cannot go.
// Only a constructor's method definition is of the constructor kind, and its class body sits just above it.
export const blockStatement: Mutator = {
  name: 'BlockStatement',
  source: 'stryker',
  parts: [
    on('BlockStatement', (node, { parent, ancestors, source }) => {
      const isOnlyDirectives = node.body.every((statement) => statement.type === 'ExpressionStatement' && Boolean(statement.directive))
      if (isOnlyDirectives || sideParents.has(parent.type)) return []
      const emptied = [{ start: node.start, end: node.end, replacement: '{}', kind: 'block' as const }]
      const method = ancestors.at(-2)
      const holder = method ?? node
      if (!('kind' in holder) || holder.kind !== 'constructor' || !superCallPattern.test(text(source, node))) return emptied
      const { value } = ofType(itemAt(ancestors, ancestors.length - 2), 'MethodDefinition')
      const classBody = ofType(itemAt(ancestors, ancestors.length - 3), 'ClassBody')
      const hasField = classBody.body.some((member) => member.type === 'PropertyDefinition' && member.value !== null)
      const hasParameterProperty = value.params.some((param) => param.type === 'TSParameterProperty')
      return hasField || hasParameterProperty ? [] : emptied
    }),
  ],
}
