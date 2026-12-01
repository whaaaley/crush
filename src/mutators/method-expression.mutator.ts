import { propertyNameOf } from '../decisions/decide.ts'
import { ofType } from '../utils/ast.ts'
import { type Mutator, on, replace, text } from './mutator.ts'

// Stryker's table after its reverse loop, which maps each swap back except `setUTCDate`, so `setTime` stays `setDate`; a null swap drops the call.
const replacements = new Map<string, string | null>([
  ['charAt', null],
  ['endsWith', 'startsWith'],
  ['every', 'some'],
  ['filter', null],
  ['reverse', null],
  ['slice', null],
  ['sort', null],
  ['substr', null],
  ['substring', null],
  ['toLocaleLowerCase', 'toLocaleUpperCase'],
  ['toLowerCase', 'toUpperCase'],
  ['trim', null],
  ['trimEnd', 'trimStart'],
  ['min', 'max'],
  ['setDate', 'setTime'],
  ['setFullYear', 'setMonth'],
  ['setHours', 'setMinutes'],
  ['setSeconds', 'setMilliseconds'],
  ['setUTCDate', 'setTime'],
  ['setUTCFullYear', 'setUTCMonth'],
  ['setUTCHours', 'setUTCMinutes'],
  ['setUTCSeconds', 'setUTCMilliseconds'],
  ['startsWith', 'endsWith'],
  ['some', 'every'],
  ['toLocaleUpperCase', 'toLocaleLowerCase'],
  ['toUpperCase', 'toLowerCase'],
  ['trimStart', 'trimEnd'],
  ['max', 'min'],
  ['setTime', 'setDate'],
  ['setMonth', 'setFullYear'],
  ['setMinutes', 'setHours'],
  ['setMilliseconds', 'setSeconds'],
  ['setUTCMonth', 'setUTCFullYear'],
  ['setUTCMinutes', 'setUTCHours'],
  ['setUTCMilliseconds', 'setUTCSeconds'],
])

// A named method's name reads as empty otherwise, which no swap holds.
export const methodExpression: Mutator = {
  name: 'MethodExpression',
  source: 'stryker',
  parts: [
    on('CallExpression', (node, context) => {
      const name = propertyNameOf(node.callee)
      if (!replacements.has(name)) return []
      const callee = ofType(node.callee, 'MemberExpression')
      const swap = replacements.get(name)
      if (!swap) return [replace(context, node, text(context.source, callee.object))]
      const raw = text(context.source, node)
      return [replace(context, node, `${raw.slice(0, callee.property.start - node.start)}${swap}${raw.slice(callee.property.end - node.start)}`)]
    }),
  ],
}
