import { describe, expect, it } from 'vite-plus/test'
import { walk } from '../utils/ast.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { type Decision, decisionCollector, ownerAt } from './decisions.ts'
import { cfgOf } from '../graph/cfg/cfg.ts'
import { pathsOf } from '../graph/cfg/paths.ts'
import { dataOf } from '../utils/safe.testing.ts'

let parses = 0

const freshPath = (): string => `fresh-${parses++}.ts`

const misreadOf = (source: string, other: string): Decision[] => {
  const parsed = parsedOf(source, freshPath())
  const collector = decisionCollector(source, parsed.comments)
  walk(parsed.program, collector.visit)
  return collector.finish(dataOf(pathsOf(parsedOf(other, freshPath())))).decisions
}

describe('misread', () => {
  it('refuses paths built from another source, naming the first node they never left', { meta: { steps: 783 } }, async () => {
    await expect(async () => misreadOf('if (a) b()', 'x')).rejects.toThrow('no entry for Identifier at L1C4')
  })
})

describe('long tests', () => {
  // A record captures the arguments of every call into crush's own code, so 3,000 operands take seconds under a record where they take a fraction of one alone.
  const operandsReason = 'a recursive walk survives about 2,000 operands, so only a test of 3,000 proves the chain keeps its own stack'
  it('splits a test of more operands than the call stack holds', { timeout: 30_000, meta: { steps: 1570184, stepsReason: operandsReason } }, () => {
    const source = `if (${'a || '.repeat(3000)}a) b`
    const { decisions } = dataOf(cfgOf({ source, parsed: parsedOf(source, freshPath()), project: new Map() }))
    expect(decisions.filter(({ kind }) => kind === 'operand').length).toBe(3001)
  })
})

const idsOf = (source: string): string[] => {
  return dataOf(cfgOf({ source, parsed: parsedOf(source, freshPath()), project: new Map() }))
    .decisions.filter(({ probe }) => probe)
    .map(({ id }) => id)
}

describe('ids', () => {
  it('a fork names the binding its arrow is written to', { meta: { steps: 2884 } }, () => {
    expect(idsOf('const f = (a) => { if (a) g() }')).toEqual(['["if","f","a",0]'])
  })

  it('a fork names its function declaration', { meta: { steps: 2473 } }, () => {
    expect(idsOf('function f(a) { if (a) g() }')).toEqual(['["if","f","a",0]'])
  })

  it('a fork names its class field', { meta: { steps: 3467 } }, () => {
    expect(idsOf('class C { f = (a) => { if (a) g() } }')).toEqual(['["if","C.f","a",0]'])
  })

  it('a fork names the target its function is assigned to', { meta: { steps: 3249 } }, () => {
    expect(idsOf('o.f = function (a) { if (a) g() }')).toEqual(['["if","o.f","a",0]'])
  })

  it('a fork names its object method', { meta: { steps: 3534 } }, () => {
    expect(idsOf('const o = { m(a) { if (a) g() } }')).toEqual(['["if","m","a",0]'])
  })

  it('a fork under a computed key names the function around it', { meta: { steps: 4205 } }, () => {
    expect(idsOf('const h = (k) => ({ [k]: (a) => { if (a) g() } })')).toEqual(['["if","h","a",0]'])
  })

  describe(
    'decisionCollector',
    {
      meta: {
        justifies: [
          {
            id: 'tell|src/decisions/decisions.ts|decisionCollector|0|[]',
            basis: '589c9610789f2de7952e4259b99bd10b44353f97905028212b5d075cb90e2cad',
            reason: 'a made-up entry has no name and no span, so no decision ever finds it as its owner',
          },
        ],
      },
    },
    () => {
      it('a fork at the top of the file runs under no case and is no fork', { meta: { steps: 1379 } }, () => {
        expect(idsOf('if (a) g()')).toEqual([])
      })
    },
  )

  it('the same code forking again in one function counts each occurrence', { meta: { steps: 5696 } }, () => {
    expect(idsOf('const f = (a) => { if (a) g(); if (a) h(); if (a) k() }')).toEqual(['["if","f","a",0]', '["if","f","a",1]', '["if","f","a",2]'])
  })

  it('a function written to a destructuring names no binding', { meta: { steps: 3503 } }, () => {
    expect(idsOf('const { length } = (a) => { if (a) g() }')).toEqual(['["if","","a",0]'])
  })

  it('a callback at the top of the file is observed where it is handed', { meta: { steps: 2399 } }, () => {
    expect(idsOf('xs.filter((x) => x.ok)')).toEqual(['["callback","","x.ok",0]'])
  })

  it('a class bound to a name takes that name', { meta: { steps: 3851 } }, () => {
    expect(idsOf('const K = class { m(a) { if (a) g() } }')).toEqual(['["if","K.m","a",0]'])
  })

  it('a class field initializer runs under no function and is no fork', { meta: { steps: 2263 } }, () => {
    expect(idsOf('class C { x = a ? 1 : 2 }')).toEqual([])
  })
})

describe('ownerAt', () => {
  const owners = [
    { start: 0, end: 50, name: 'A', isFunction: false },
    { start: 10, end: 40, name: undefined, isFunction: true },
    { start: 20, end: 30, name: 'read', isFunction: true },
  ]

  it('names every named owner strictly holding an offset, outermost first, skipping the unnamed', { meta: { steps: 12 } }, () => {
    expect(ownerAt(owners, 25)).toBe('A.read')
  })

  it('leaves out an owner the offset only touches at its start or its end', { meta: { steps: 21 } }, () => {
    expect([ownerAt(owners, 20), ownerAt(owners, 30)]).toEqual(['A', 'A'])
  })
})

describe('inside', () => {
  it('a fork starting where a function starts is outside that function', { meta: { steps: 1746 } }, () => {
    expect(idsOf('const v = function () {} || x')).toEqual([])
  })

  it('a fork starting where a function ends is outside that function', { meta: { steps: 2092 } }, () => {
    expect(idsOf('function f() {}if (a) b()')).toEqual([])
  })
})
