import { present, type Visit } from '../utils/ast.ts'
import { type Decide, probeOf, propertyNameOf } from './decide.ts'

const decidingMethods: ReadonlySet<string> = new Set(['filter', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex'])

// A callback handed to a per-item method decides, per item, whether the item counts.
// A function under a call is its argument or its callee, and a callee that is a function names no method.
export const decidesPerItem = (parent: Visit['parent']): boolean => parent.type === 'CallExpression' && decidingMethods.has(propertyNameOf(parent.callee))

// The tests that pick a side: if, ternary and loop tests, and a per-item callback's answer.
export const forks = ({ node, parent }: Visit, { decideTest }: Decide): void => {
  switch (node.type) {
    case 'IfStatement':
      return decideTest('if', node, node.test, { node: node.consequent, side: true })
    case 'ConditionalExpression':
      return decideTest('ternary', node, node.test, { node: node.consequent, side: true })
    case 'WhileStatement':
      return decideTest('while', node, node.test, { node: node.body, side: true })
    case 'DoWhileStatement':
      return decideTest('doWhile', node, node.test, { node: node.body, side: true })
    case 'ArrowFunctionExpression':
    case 'FunctionExpression': {
      if (!decidesPerItem(parent)) return
      const body = present(node.body)
      // A braced callback has no one expression to read, so its result is read as it returns.
      return decideTest('callback', node, body, undefined, body.type === 'BlockStatement' ? probeOf('callback', node, '') : undefined)
    }
    // Last, so a node of any other type reaching it is refused by its own test, which a switch case also carries.
    case 'ForStatement':
      if (node.test) decideTest('for', node, node.test, { node: node.body, side: true })
      return
  }
}
