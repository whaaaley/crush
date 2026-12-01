import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../utils/ast.testing.ts'
import { cfgOf, type DecisionKind } from '../graph/cfg/cfg.ts'
import { dataOf } from '../utils/safe.testing.ts'

let parses = 0

const keysOf = (kind: DecisionKind, source: string): string[] => {
  return dataOf(cfgOf({ source, parsed: parsedOf(source, `fresh-throws-${parses++}.ts`), project: new Map() }))
    .decisions.filter((decision) => decision.kind === kind)
    .map((decision) => decision.key)
}

describe('decided', () => {
  it('a finally holding a throw overrides its try', { meta: { steps: 3128 } }, () => {
    expect(keysOf('finallyOverride', 'function f() { try { g() } finally { throw e } }')).toEqual(['L1C35'])
  })

  it('a return inside a function in a finally overrides nothing', { meta: { steps: 3413 } }, () => {
    expect(keysOf('finallyOverride', 'try { g() } finally { const h = () => { return 1 } }')).toEqual([])
  })

  it('an in is keyed at its operator, past one a comment writes', { meta: { steps: 1100 } }, () => {
    expect(keysOf('mayThrow', 'a /* in */ in b')).toEqual(['L1C11'])
  })

  it('a tagged template and a dynamic import may throw', { meta: { steps: 1952 } }, () => {
    expect(keysOf('mayThrow', 't`a`; import("a")')).toEqual(['L1C0', 'L1C6'])
  })

  it('an in or instanceof may throw where any other operator coerces', { meta: { steps: 1088 } }, () => {
    expect(keysOf('mayThrow', 'a in b')).toEqual(['L1C2'])
  })

  it('arithmetic coerces rather than throws', { meta: { steps: 1456 } }, () => {
    expect(keysOf('mayThrow', 'x = a + b')).toEqual([])
  })
})
