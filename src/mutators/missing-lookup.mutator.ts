import { propertyNameOf } from '../decisions/decide.ts'
import { type Mutator, on, replace } from './mutator.ts'

const absentLookups = new Map([
  ['get', 'undefined'],
  ['find', 'undefined'],
  ['findLast', 'undefined'],
  ['at', 'undefined'],
  ['indexOf', '-1'],
  ['lastIndexOf', '-1'],
  ['findIndex', '-1'],
  ['findLastIndex', '-1'],
])

// A lookup answers as if it found nothing, except one feeding `??`, whose fork already takes the absent side; only `??` carries that operator.
export const missingLookup: Mutator = {
  name: 'MissingLookup',
  source: 'cfg',
  parts: [
    on('CallExpression', (node, context) => {
      const absent = absentLookups.get(propertyNameOf(node.callee))
      if (!absent || (context.parent.type === 'LogicalExpression' && context.parent.operator === '??' && context.key === 'left')) return []
      return [replace(context, node, absent)]
    }),
  ],
}
