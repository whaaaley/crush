import { type Mutator, on, replace } from './mutator.ts'

// A yielded value becomes undefined, leaving a bare `yield` and a delegated `yield*` alone.
export const yieldValue: Mutator = {
  name: 'YieldValue',
  source: 'cfg',
  parts: [on('YieldExpression', (node, context) => (node.delegate || !node.argument ? [] : [replace({ ...context, chain: null }, node.argument, 'undefined')]))],
}
