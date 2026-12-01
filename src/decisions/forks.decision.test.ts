import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../utils/ast.testing.ts'
import { cfgOf, type DecisionKind } from '../graph/cfg/cfg.ts'
import { dataOf } from '../utils/safe.testing.ts'

let parses = 0

const keysOf = (kind: DecisionKind, source: string): string[] => {
  return dataOf(cfgOf({ source, parsed: parsedOf(source, `fresh-forks-${parses++}.ts`), project: new Map() }))
    .decisions.filter((decision) => decision.kind === kind)
    .map((decision) => decision.key)
}

describe('decided', () => {
  describe(
    'resolverOf.decideTest',
    {
      meta: {
        justifies: [
          {
            id: 'crush|src/decisions/decide.ts|resolverOf.decideTest|0|entryAt(listedIn, part, `${part.type} at ${keyAt(part.start)}`)',
            basis: 'c1aaa462dcfd3ef9d71ee7ab31e65eb7f8aff18f61eb05740a5206fd5673a522',
            reason: 'ESLint lists every operand it enters in a segment, so the refusal and its name are never reached',
          },
        ],
      },
    },
    () => {
      it('a chain inside a test chain splits into its own operands', { meta: { steps: 2460 } }, () => {
        expect(keysOf('operand', 'if ((a && b) || c) d()')).toEqual(['L1C0.0', 'L1C0.1', 'L1C0.2'])
      })
    },
  )

  describe(
    'forks',
    {
      meta: {
        justifies: [
          {
            id: 'side|src/decisions/forks.decision.ts|forks|1|!body',
            basis: '2885ac330eff550f0d55832aabc9459d9447bc784a626aa8aaade45e360920dd',
            reason: 'a callback passed to a call always has a body, and only an overload signature lacks one',
          },
        ],
      },
    },
    () => {
      it('a callback handed by a computed or private name decides nothing', { meta: { steps: 7097 } }, () => {
        expect(keysOf('callback', "xs['filter']((x) => x); class A { #filter(f) {} m(xs) { this.#filter((x) => x) } }")).toEqual([])
      })
    },
  )

  it('a for loop with no test decides nothing', { meta: { steps: 695 } }, () => {
    expect(keysOf('for', 'for (;;) break')).toEqual([])
  })

  it('a function expression handed to a deciding method decides per item', { meta: { steps: 2500 } }, () => {
    expect(keysOf('callback', 'xs.filter(function (x) { return x })')).toEqual(['L1C10'])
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
  it('an if is read as its test', { meta: { steps: 2868 } }, () => {
    expect(probesOf('if', 'if (a > 1) f()')).toEqual(['test a > 1'])
  })

  it('a braced callback is read as the result it returns', { meta: { steps: 3442 } }, () => {
    expect(probesOf('callback', 'xs.some((x) => { return x })')).toEqual(['callback (x) => { return x }'])
  })

  it('an operand is read as itself', { meta: { steps: 2884 } }, () => {
    expect(probesOf('operand', 'if (a && b) f()')).toEqual(['test a', 'test b'])
  })

  it('a while (true) loops on purpose and is not observed', { meta: { steps: 2285 } }, () => {
    expect(probesOf('while', 'while (true) f()')).toEqual(['none'])
  })

  it('an if at the top of the file runs under no case and is not observed', { meta: { steps: 2811 } }, () => {
    expect(probesOf('if', '}); if (a) g(); (() => {')).toEqual(['none'])
  })
})
