import { type Node, present } from '../utils/ast.ts'
import { type Crush, forksFor, replaced, type Site } from './crush.ts'

// Forces a per-item callback to always answer true, or always false.
export const callback: Crush = {
  name: 'callback',
  decisionKinds: ['callback'],
  sitesIn: ({ forks }) => {
    return forksFor(callback, forks).flatMap((decision): Site[] => {
      // An async callback answers a promise, which every deciding method reads as true, so forcing it to false changes nothing a fold could show.
      // A callback decision is only ever made for an arrow or function handed to a deciding method, each with a body.
      const { node } = decision
      if ((node.type !== 'ArrowFunctionExpression' && node.type !== 'FunctionExpression') || node.async) return []
      const body: Node = present(node.body)
      const answer = (value: boolean): string => (body.type === 'BlockStatement' ? `{ return ${value} }` : String(value))
      return [true, false].map((value) => replaced(decision, String(!value), value, body, answer(value)))
    })
  },
}
