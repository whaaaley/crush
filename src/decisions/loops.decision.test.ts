import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../utils/ast.testing.ts'
import { cfgOf, type DecisionKind } from '../graph/cfg/cfg.ts'
import { dataOf } from '../utils/safe.testing.ts'

let parses = 0

const keysOf = (kind: DecisionKind, source: string): string[] => {
  return dataOf(cfgOf({ source, parsed: parsedOf(source, `fresh-loops-${parses++}.ts`), project: new Map() }))
    .decisions.filter((decision) => decision.kind === kind)
    .map((decision) => decision.key)
}

describe('decided', () => {
  describe(
    'leavesEarly',
    {
      meta: {
        justifies: [
          {
            id: 'tell|src/decisions/loops.decision.ts|leavesEarly|0|[]',
            basis: 'b505924c021514340b007c8254eb1df43f3d84c912eca41f6977b39fb7274b9c',
            reason: 'the body itself has no loop around it inside the for of, and no made-up ancestor is a loop either',
          },
        ],
      },
    },
    () => {
      it('a for of left by a return closes its iterator', { meta: { steps: 4072 } }, () => {
        expect(keysOf('iteratorClose', 'function f(xs) { for (const x of xs) { if (x) return x } }')).toEqual(['L1C17'])
      })
    },
  )

  it('a for of left by a throw closes its iterator', { meta: { steps: 3039 } }, () => {
    expect(keysOf('iteratorClose', 'function f(xs) { for (const x of xs) throw x }')).toEqual(['L1C17'])
  })

  it('a labeled break out of an inner loop closes the for of', { meta: { steps: 3195 } }, () => {
    expect(keysOf('iteratorClose', 'a: for (const x of xs) { while (x) break a }')).toEqual(['L1C3'])
  })

  it('a return inside a function in the body leaves the for of open', { meta: { steps: 3435 } }, () => {
    expect(keysOf('iteratorClose', 'for (const x of xs) { const g = () => { return 1 } }')).toEqual([])
  })

  it('a spread in an object literal iterates nothing', { meta: { steps: 1408 } }, () => {
    expect(keysOf('iterate', 'x = { ...o }')).toEqual([])
  })

  it('a for of iterates its iterable', { meta: { steps: 2450 } }, () => {
    expect(keysOf('iterate', 'for (const x of xs) f(x)')).toEqual(['L1C16'])
  })

  it('gives a decision with no marker to read no sides, as iterating a for of', { meta: { steps: 3705 } }, () => {
    const source = 'function f(xs) { for (const x of xs) g(x) }'
    const decisions = dataOf(cfgOf({ source, parsed: parsedOf(source, `fresh-loops-${parses++}.ts`), project: new Map() })).decisions
    expect(decisions.filter(({ kind }) => kind === 'iterate').map(({ sides }) => sides)).toEqual([{ true: [], false: [] }])
  })
})

const probesOf = (kind: DecisionKind, body: string): string[] => {
  const source = `(() => { ${body} })`
  return dataOf(cfgOf({ source, parsed: parsedOf(source, `fresh-probe-${parses++}.ts`), project: new Map() }))
    .decisions.filter((decision) => decision.kind === kind)
    .map(({ probe }) => {
      if (!probe) return 'none'
      const text = (start: number, end: number): string => source.slice(start, end)
      const parts = [`${probe.operator || 'test'} ${text(probe.start, probe.end)}`]
      if (probe.leftStart !== probe.start || probe.leftEnd !== probe.end) parts.push(`left ${text(probe.leftStart, probe.leftEnd)}`)
      if (probe.rightStart !== probe.rightEnd) parts.push(`right ${text(probe.rightStart, probe.rightEnd)}`)
      if (probe.discriminant !== '') parts.push(`on ${probe.discriminant}`)
      if (probe.reference) parts.push(`object ${text(probe.reference.objectStart, probe.reference.objectEnd)} key ${text(probe.reference.propertyStart, probe.reference.propertyEnd)}`)
      return parts.join(', ')
    })
}

describe('probes', () => {
  it('a for...of is read by its iterable', { meta: { steps: 3491 } }, () => {
    expect(probesOf('forOf', 'for (const x of xs) f(x)')).toEqual(['of xs'])
  })

  it('a for await is not observed', { meta: { steps: 4198 } }, () => {
    expect(probesOf('forAwait', 'async () => { for await (const x of xs) f(x) }')).toEqual(['none'])
  })

  it('a for...in is read by its object', { meta: { steps: 3258 } }, () => {
    expect(probesOf('forIn', 'for (const k in o) f(k)')).toEqual(['in o'])
  })
})
