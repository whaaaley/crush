import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../utils/ast.testing.ts'
import { cfgOf, type DecisionKind } from '../graph/cfg/cfg.ts'
import { dataOf } from '../utils/safe.testing.ts'

let parses = 0

const keysOf = (kind: DecisionKind, source: string): string[] => {
  return dataOf(cfgOf({ source, parsed: parsedOf(source, `fresh-shorts-${parses++}.ts`), project: new Map() }))
    .decisions.filter((decision) => decision.kind === kind)
    .map((decision) => decision.key)
}

describe('decided', () => {
  it('a ?? in a test is no operand, so it forks as a short-circuit of its own', { meta: { steps: 1891 } }, () => {
    expect(keysOf('short', 'if (a ?? b) c()')).toEqual(['L1C6'])
  })

  it('a short-circuit, a logical assignment and an optional link are keyed at their operator, past one a comment writes', { meta: { steps: 5485 } }, () => {
    expect([keysOf('short', 'x = a /* || */ || b'), keysOf('logicalAssign', 'a /* ||= */ ||= b'), keysOf('optional', 'x = a /* ?. */ ?.b; f /* ?. */ ?.(1)')]).toEqual([['L1C15'], ['L1C12'], ['L1C15', 'L1C31']])
  })

  it('a plain assignment is no logical assignment', { meta: { steps: 973 } }, () => {
    expect(keysOf('logicalAssign', 'a = b')).toEqual([])
  })

  it('a logical assignment decides at its operator', { meta: { steps: 1096 } }, () => {
    expect(keysOf('logicalAssign', 'a ??= b')).toEqual(['L1C2'])
  })

  it('an optional chain is keyed at its question mark, past any space', { meta: { steps: 2839 } }, () => {
    expect(keysOf('optional', 'x = a ?.b; f ?.(1)')).toEqual(['L1C6', 'L1C13'])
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
  it('a logical assignment to a plain read splits at its operator', { meta: { steps: 2321 } }, () => {
    expect(probesOf('logicalAssign', 'o.x ||= 1')).toEqual(['||= o.x ||= 1, left o.x, right 1'])
  })

  it('a logical assignment to a computed member captures its object and key', { meta: { steps: 2350 } }, () => {
    expect(probesOf('logicalAssign', 'o[k] &&= 1')).toEqual(['&&= o[k] &&= 1, left o[k], right 1, object o key k'])
  })

  it('a nullish assignment keeps its operator', { meta: { steps: 1914 } }, () => {
    expect(probesOf('logicalAssign', 'x ??= 1')).toEqual(['??= x ??= 1, left x, right 1'])
  })

  it('a logical assignment through a call is not observed', { meta: { steps: 2690 } }, () => {
    expect(probesOf('logicalAssign', 'f().x ||= 1')).toEqual(['none'])
  })

  it('an optional member is read by its object', { meta: { steps: 2458 } }, () => {
    expect(probesOf('optional', 'x = o?.b')).toEqual(['optional o'])
  })

  it('an optional method call keeps its receiver', { meta: { steps: 3058 } }, () => {
    expect(probesOf('optional', 'x = o.m?.(1)')).toEqual(['method o.m, left o'])
  })

  it('an optional call of a plain function is read by its callee', { meta: { steps: 2675 } }, () => {
    expect(probesOf('optional', 'x = f?.(1)')).toEqual(['optional f'])
  })

  it('an optional call through a chain in parentheses is read through it', { meta: { steps: 3351 } }, () => {
    expect(probesOf('optional', 'x = (o?.m)?.(1)')).toEqual(['method o?.m, left o', 'optional o'])
  })

  it('an optional call with no argument is read by its callee, or a method call by its receiver, like one with arguments', { meta: { steps: 5199 } }, () => {
    expect([probesOf('optional', 'x = f?.()'), probesOf('optional', 'x = o.n?.()')]).toEqual([['optional f'], ['method o.n, left o']])
  })

  it('a default is read by the value it gives', { meta: { steps: 3129 } }, () => {
    expect(probesOf('valueDefault', 'const f = (a = 1) => a')).toEqual(['value 1'])
  })
})
