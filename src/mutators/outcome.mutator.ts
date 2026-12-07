import { type Node, present } from '../utils/ast.ts'
import { type Context, type Mutation, type Mutator, replace, statement, text } from './mutator.ts'
import { outcomeMutatorName } from './mutator.names.ts'

// Each arm of a ternary is an outcome of its own, so a result splits a ternary into its arms.
const leavesOf = (node: Node): Node[] => (node.type === 'ConditionalExpression' ? [...leavesOf(node.consequent), ...leavesOf(node.alternate)] : [node])

// What a function gives back: a return's argument, or an arrow's expression body, which sits under the arrow rather than inside a return.
const resultOf = ({ node, parent, key }: Context): Node | null => {
  if (node.type === 'ReturnStatement') return node.argument
  return parent.type === 'ArrowFunctionExpression' && parent.expression && key === 'body' ? node : null
}

// Matches a falsy literal: false, null, undefined, 0, or an empty string or template.
export const falsyPattern = /^(false|null|undefined|0|''|""|``)$/

// `undefined` reads as falsy to every caller testing the result, so a falsy result's mutant gives `true`.
const isFalsy = (source: string, leaf: Node): boolean => {
  switch (leaf.type) {
    case 'UnaryExpression':
      return leaf.operator === 'void' || falsyPattern.test(text(source, leaf))
    case 'SequenceExpression':
      return isFalsy(source, present(leaf.expressions.at(-1)))
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
    case 'TSNonNullExpression':
    case 'TSTypeAssertion':
      return isFalsy(source, leaf.expression)
    default:
      return falsyPattern.test(text(source, leaf))
  }
}

// Outcome mutants: what a function gives back becomes a wrong result, and a throw is dropped, so a test must check what the function does.
export const outcome: Mutator = {
  name: outcomeMutatorName,
  source: 'crush',
  parts: [
    {
      type: null,
      mutate: (context): Mutation[] => {
        if (context.node.type === 'ThrowStatement') return [statement(context.node, '')]
        const result = resultOf(context)
        return result ? leavesOf(result).map((leaf) => replace(context, leaf, isFalsy(context.source, leaf) ? 'true' : 'undefined')) : []
      },
    },
  ],
}
