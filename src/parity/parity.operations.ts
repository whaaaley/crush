import { extname } from 'node:path'
import { type ParseResult, parseSync } from 'oxc-parser'
import { itemAt } from '../utils/lookup.ts'

// A JavaScript or TypeScript source file, as a name ending in .ts, .tsx, .js, .jsx, .mjs or .cjs.
export const checkedFilePattern = /\.(tsx?|jsx?|mjs|cjs)$/

// Larger files are generated bundles, which no project writes by hand and which slow the walk most.
const sizeLimit = 1_000_000

export const skipsFolder = (name: string): boolean => name === 'node_modules' || name.startsWith('.')

export const checksFile = (name: string, size: number): boolean => checkedFilePattern.test(name) && !name.endsWith('.d.ts') && size < sizeLimit

// A `.cjs` file is CommonJS and every other file a module, a plain `.js` file included, and `.jsx` and `.tsx` hold JSX.
export type Skip = 'commonjs' | 'jsx'

const skips: ReadonlyMap<string, Skip> = new Map([
  ['.cjs', 'commonjs'],
  ['.jsx', 'jsx'],
  ['.tsx', 'jsx'],
])

// crush reads neither CommonJS nor JSX, so those files are never compared.
export const skipOf = (path: string): Skip | null => skips.get(extname(path)) ?? null

// A walk too deep for the call stack, which neither side can finish, as against a check that went wrong.
export const overflows = (error: Error): boolean => error instanceof RangeError && error.message === 'Maximum call stack size exceeded'

// Oxc otherwise guesses a script for a file with no import or export, so a module is parsed as one.
export const parsedAsModule = (source: string, path: string): ParseResult => parseSync(path, source, { preserveParens: false, sourceType: 'module' })

// Each code path or scope as a list of tokens, compared token by token.
export type View = string[][]

type DifferenceInput = { ours: View; theirs: View; noun: string; oracle: string }

const tokenAt = (entry: string[], index: number): string => entry.at(index) ?? 'nothing'

// The first token where crush and the oracle part, as `scope 3: crush xR@4>-, eslint-scope xR@4>Variable@0`, or null when they agree.
export const firstDifference = ({ ours, theirs, noun, oracle }: DifferenceInput): string | null => {
  const shared = Math.min(ours.length, theirs.length)
  for (let index = 0; index < shared; index++) {
    const mine = itemAt(ours, index)
    const other = itemAt(theirs, index)
    const at = mine.findIndex((token, place) => token !== other[place])
    const token = at === -1 && mine.length !== other.length ? mine.length : at
    if (token !== -1) return `${noun} ${index + 1}: crush ${tokenAt(mine, token)}, ${oracle} ${tokenAt(other, token)}`
  }

  if (ours.length === theirs.length) return null
  return `crush has ${ours.length} ${noun}s, ${oracle} ${theirs.length}`
}

export type Tally = { same: number; differ: number; failed: number; crushOverflowed: number; oracleOverflowed: number }

export const tallyOf = (): Tally => ({ same: 0, differ: 0, failed: 0, crushOverflowed: 0, oracleOverflowed: 0 })

export const summaryOf = (name: string, { same, differ, failed, crushOverflowed, oracleOverflowed }: Tally): string => {
  return `${name}: ${same} same, ${differ} differ, ${failed} failed, ${crushOverflowed} overflowed in crush, ${oracleOverflowed} in the oracle`
}

type ProblemsInput = { total: number; read: number; undecodable: number; tallies: Record<string, Tally> }

// What fails a run: a stop on the budget, a file oxc could not decode, and per check a difference, a throw, an overflow in crush, or nothing compared.
// An oracle's walk is the library's own recursion, so its overflow leaves nothing to compare but is no fault of crush.
export const problemsOf = ({ total, read, undecodable, tallies }: ProblemsInput): string[] => {
  const problems: string[] = []
  if (read < total) problems.push(`stopped after ${read} of ${total} files`)
  if (undecodable) problems.push(`${undecodable} undecodable`)
  for (const [check, { same, differ, failed, crushOverflowed }] of Object.entries(tallies)) {
    if (differ) problems.push(`${check}: ${differ} differ`)
    if (failed) problems.push(`${check}: ${failed} failed`)
    if (crushOverflowed) problems.push(`${check}: ${crushOverflowed} overflowed in crush`)
    if (!same && !differ) problems.push(`${check}: no file compared`)
  }

  return problems
}
