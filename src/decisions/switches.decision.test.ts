import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../utils/ast.testing.ts'
import { cfgOf, type DecisionKind } from '../graph/cfg/cfg.ts'
import { dataOf } from '../utils/safe.testing.ts'

let parses = 0

const keysOf = (kind: DecisionKind, source: string): string[] => {
  return dataOf(cfgOf({ source, parsed: parsedOf(source, `fresh-switches-${parses++}.ts`), project: new Map() }))
    .decisions.filter((decision) => decision.kind === kind)
    .map((decision) => decision.key)
}

describe('decided', () => {
  it('a switch forks to its default clause', { meta: { steps: 2799 } }, () => {
    expect(keysOf('switchDefault', 'switch (k) { case 1: f(); default: g() }')).toEqual(['L1C26'])
  })

  it('a switch with no cases decides no case, and a case with no statement after it still decides', { meta: { steps: 1585 } }, () => {
    expect(keysOf('case', 'switch (k) {} switch (k) { case 1: }')).toEqual(['L1C27'])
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
  it('a case on this carries it', { meta: { steps: 2787 } }, () => {
    expect(probesOf('case', 'switch (this) { case a: f() }')).toEqual(['case a, on this'])
  })

  it('a case on an optional chain carries it', { meta: { steps: 3530 } }, () => {
    expect(probesOf('case', 'switch (o?.k) { case 1: f() }')).toEqual(['case 1, on o?.k'])
  })

  it('a default written last is read by its keyword', { meta: { steps: 3940 } }, () => {
    expect(probesOf('switchDefault', 'switch (k) { case 1: f(); default: g() }')).toEqual(['default default, on k'])
  })

  it('a switch with no default has no default to observe', { meta: { steps: 2813 } }, () => {
    expect(probesOf('switchDefault', 'switch (k) { case 1: f() }')).toEqual(['none'])
  })

  it('a default on a call is not observed', { meta: { steps: 2785 } }, () => {
    expect(probesOf('switchDefault', 'switch (f()) { default: g() }')).toEqual(['none'])
  })

  it('a case on an optional chain through a computed key is not observed', { meta: { steps: 3566 } }, () => {
    expect(probesOf('case', 'switch (o?.[k]) { case 1: f() }')).toEqual(['none'])
  })

  it('a default after several cases is read by its keyword', { meta: { steps: 5362 } }, () => {
    expect(probesOf('switchDefault', 'switch (k) { case 1: f(); case 2: g(); default: h() }')).toEqual(['default default, on k'])
  })
})
