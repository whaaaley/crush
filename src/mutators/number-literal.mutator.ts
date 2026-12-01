import { type Mutator, on, replace } from './mutator.ts'

// PIT's inline constant rule: an integer one becomes zero, any other integer grows by one, and a fraction becomes one.
export const replacementOf = (value: number): string => {
  if (!Number.isInteger(value)) return '1'
  return value === 1 ? '0' : String(value + 1)
}

// A number under `key` names a member, as `{ 1: a }`, rather than a value a case could tell apart.
export const numberLiteral: Mutator = {
  name: 'NumberLiteral',
  source: 'pit',
  parts: [on('Literal', (node, context) => (typeof node.value !== 'number' || context.key === 'key' ? [] : [replace(context, node, replacementOf(node.value))]))],
}
