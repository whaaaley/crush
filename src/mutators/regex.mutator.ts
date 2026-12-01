import * as weaponRegex from 'weapon-regex'
import { safe } from '../utils/safe.ts'
import { type Mutator, on, replace, text } from './mutator.ts'

// weapon-regex refuses a pattern it cannot parse, which then has no mutants.
const patternsOf = (pattern: string, flags: string): string[] => {
  const { data: mutants, error } = safe(() => weaponRegex.mutate(pattern, flags, { mutationLevels: [1] }))
  if (error) return []
  return mutants.map((mutant) => mutant.pattern)
}

const literal = on('Literal', (node, context) => {
  if (!('regex' in node)) return []
  const { pattern, flags } = node.regex
  return patternsOf(pattern, flags).map((mutant) => replace(context, node, `/${mutant}/${flags}`))
})

// The pattern argument is replaced on its own, so a chain around the constructor never widens the site.
// Its mutants read the pattern alone, since the call keeps its flags as they are, and weapon-regex refuses a pattern that is no written string.
const constructed = on('NewExpression', (node, context) => {
  if (text(context.source, node.callee) !== 'RegExp') return []
  const [first = node] = node.arguments
  const pattern = first.type === 'Literal' ? first.value : null
  if (typeof pattern !== 'string') return []
  return patternsOf(pattern, '').map((mutant) => replace({ ...context, chain: null }, first, JSON.stringify(mutant)))
})

// Each level 1 mutant of a regex literal, or of the pattern string handed to `new RegExp`.
export const regex: Mutator = { name: 'Regex', source: 'stryker', parts: [literal, constructed] }
