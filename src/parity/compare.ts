import type { Program } from 'oxc-parser'
import { safe } from '../utils/safe.ts'
import { firstDifference, overflows, type View } from './parity.operations.ts'
import { eslintCodePathsOf, eslintScopesOf, portCodePathsOf, portScopesOf, type Ports } from './views.ts'

export const checks = ['code paths', 'scopes'] as const

export type Check = (typeof checks)[number]

export const oracles: Record<Check, string> = { 'code paths': 'ESLint', scopes: 'eslint-scope' }

type Side = 'crush' | 'oracle'

// One check's result on one file.
export type Outcome = { kind: 'same' } | { kind: 'differ'; difference: string } | { kind: 'failed'; side: Side; message: string } | { kind: 'overflowed'; side: Side }

type Run = ReturnType<typeof safe<View>>

const nouns: Record<Check, string> = { 'code paths': 'code path', scopes: 'scope' }

const outcomeOf = (check: Check, ours: Run, theirs: Run): Outcome => {
  const { data: mine, error: ourError } = ours
  if (ourError) return overflows(ourError) ? { kind: 'overflowed', side: 'crush' } : { kind: 'failed', side: 'crush', message: ourError.message }
  const { data: other, error: theirError } = theirs
  if (theirError) return overflows(theirError) ? { kind: 'overflowed', side: 'oracle' } : { kind: 'failed', side: 'oracle', message: theirError.message }
  const difference = firstDifference({ ours: mine, theirs: other, noun: nouns[check], oracle: oracles[check] })
  return difference ? { kind: 'differ', difference } : { kind: 'same' }
}

type OutcomesInput = { ports: Ports; program: Program; source: string; path: string }

// Both checks on one parsed file, the ports reading the tree before the oracles add ranges, locations and parents to it.
export const outcomesOf = ({ ports, program, source, path }: OutcomesInput): Record<Check, Outcome> => {
  const ourCodePaths = safe(() => portCodePathsOf(ports, program))
  const ourScopes = safe(() => portScopesOf(ports, program))
  const theirScopes = safe(() => eslintScopesOf(program))
  // ESLint can still overflow the stack on a deep tree, so its run stays inside safe beside the failure it answers.
  const caughtCodePaths = safe(() => eslintCodePathsOf({ program, source, path }))
  const theirCodePaths = caughtCodePaths.error ? caughtCodePaths : caughtCodePaths.data
  return { 'code paths': outcomeOf('code paths', ourCodePaths, theirCodePaths), scopes: outcomeOf('scopes', ourScopes, theirScopes) }
}
