import { describe, expect, it } from 'vite-plus/test'
import { codePathWalker } from '../graph/cfg/code-paths/analyzer.ts'
import { type Reference, resolvedOf, scopeWalker, type Variable } from '../graph/cfg/scopes/scopes.ts'
import { outcomesOf } from './compare.ts'
import { parsedAsModule } from './parity.operations.ts'

const source = 'let a = 1\nexport const b = a'

describe('All Parity Compare Tests', () => {
  it('a file the ports and the oracles agree on is the same for both checks', { meta: { steps: 2271 } }, () => {
    const { program } = parsedAsModule(source, 'a.js')
    expect(outcomesOf({ ports: { codePathWalker, scopeWalker, resolvedOf }, program, source, path: 'a.js' })).toEqual({ 'code paths': { kind: 'same' }, scopes: { kind: 'same' } })
  })

  it('a port that recurses forever overflows on the crush side', { meta: { steps: 2221 } }, () => {
    // Arrange
    // oxlint-disable-next-line only-used-in-recursion -- the stand-in exists to recurse forever on what it is handed
    const recursing = (reference: Reference): Variable | null => recursing(reference)
    const { program } = parsedAsModule(source, 'a.js')

    // Act
    const outcomes = outcomesOf({ ports: { codePathWalker, scopeWalker, resolvedOf: recursing }, program, source, path: 'a.js' })

    // Assert
    expect(outcomes.scopes).toEqual({ kind: 'overflowed', side: 'crush' })
  })
})
