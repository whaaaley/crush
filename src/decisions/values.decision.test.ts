import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../utils/ast.testing.ts'
import { cfgOf, type DecisionKind } from '../graph/cfg/cfg.ts'
import { dataOf } from '../utils/safe.testing.ts'

let parses = 0

const keysOf = (kind: DecisionKind, source: string): string[] => {
  return dataOf(cfgOf({ source, parsed: parsedOf(source, `fresh-values-${parses++}.ts`), project: new Map() }))
    .decisions.filter((decision) => decision.kind === kind)
    .map((decision) => decision.key)
}

describe('decided', () => {
  describe(
    'objectNameOf',
    {
      meta: {
        justifies: [
          {
            id: "tell|src/decisions/decide.ts|objectNameOf|0|''",
            basis: 'a24d229e409ff4e4ff65fadefacb146c9ca9e444fba95ac910322a914c69dd5c',
            reason: 'only Math matters to the caller, and no fallback name is Math, so every fallback answers that the object is not Math',
          },
          {
            id: "crush|src/decisions/decide.ts|objectNameOf|0|inner.object.type !== 'Identifier'",
            basis: '6f1ff008285d97beb976e83b0015ca4328738f55d08c49458207cf70ff01852e',
            reason: 'an object that is no identifier has no name, which is never Math, so the check only narrows',
          },
        ],
      },
    },
    () => {
      it("only Math's max and min give an odd result among member calls", { meta: { steps: 5517 } }, () => {
        expect(keysOf('oddResult', 'Math.max(1); Math.abs(1); o.max(1); a.b.max(1)')).toEqual(['L1C8'])
      })
    },
  )

  it('a coercing operator is keyed at its operator, past one a comment writes', { meta: { steps: 1468 } }, () => {
    expect(keysOf('coerce', 'x = a /* + */ + b')).toEqual(['L1C14'])
  })

  it('a call of a function declaration parameter dispatches', { meta: { steps: 1908 } }, () => {
    expect(keysOf('dispatch', 'function f(g) { g() }')).toEqual(['L1C17'])
  })

  describe(
    'parameterNamesOf',
    {
      meta: {
        justifies: [
          {
            id: "crush|src/decisions/decide.ts|parameterNamesOf|0|param.type === 'Identifier'",
            basis: '897819cb4aa4c17001b9e327de6c50b7b0b5490490477dabce65b600ab0e7442',
            reason: 'a walk visits nothing at its own root, so a plain name is added here, and a pattern adding its own undefined name matches no callee',
          },
          {
            id: "crush|src/decisions/decide.ts|parameterNamesOf|0|node.type === 'Identifier'",
            basis: '6e5af7d61523099ff6fb5f255d11ccde1377317e70ab983d2590a404d9c6d3c4',
            reason: 'a node that is no identifier adds an undefined name, which matches no callee',
          },
        ],
      },
    },
    () => {
      it('a call of any parameter dispatches, not only the first', { meta: { steps: 2150, answers: 'crush|src/decisions/decide.ts|parameterNamesOf|0|fn.params' } }, () => {
        expect(keysOf('dispatch', 'function f(a, g) { g() }')).toEqual(['L1C20'])
      })
    },
  )

  it('a call of a function expression parameter dispatches', { meta: { steps: 2320 } }, () => {
    expect(keysOf('dispatch', 'const f = function (g) { g() }')).toEqual(['L1C26'])
  })

  describe(
    'toolsOf.isParameter',
    {
      meta: {
        justifies: [
          {
            id: 'tell|src/decisions/decide.ts|toolsOf.isParameter|0|parameters.get(ancestor)',
            basis: '261a2db34d38e161e71780138d5d7855c260bc6c88b744a6565b38ea4e7b44a3',
            reason: 'the cache only saves reading the same function parameters again, which give the same names',
          },
          {
            id: 'crush|src/decisions/decide.ts|toolsOf.isParameter|1|kept',
            basis: '89bbd7ca0303d0c4abe9539bc8dd8c4ffa38d34954b42b96fcded1080d65e329',
            reason: 'the cache only saves reading the same function parameters again, which give the same names',
          },
        ],
      },
    },
    () => {
      it('a destructured parameter dispatches, but not the key it is read from', { meta: { steps: 3538 } }, () => {
        expect(keysOf('dispatch', 'const f = ({ a: g }) => a() + g()')).toEqual(['L1C31'])
      })
    },
  )

  it("a parameter's default value binds nothing", { meta: { steps: 2505 } }, () => {
    expect(keysOf('dispatch', 'const f = (g = h) => h()')).toEqual([])
  })

  it('a strict equality coerces nothing, and in may throw', { meta: { steps: 2026 } }, () => {
    expect(keysOf('coerce', 'a === b; a in b')).toEqual([])
  })

  it('an update coerces its operand', { meta: { steps: 790 } }, () => {
    expect(keysOf('coerce', 'i++')).toEqual(['L1C0'])
  })

  it("a tagged template's own literal coerces nothing", { meta: { steps: 1750 } }, () => {
    expect(keysOf('coerce', 't`a${b}`')).toEqual([])
  })

  it('a class expression forks on its parent too', { meta: { steps: 1466 } }, () => {
    expect(keysOf('classHeritage', 'x = class extends B {}')).toEqual(['L1C18'])
  })

  describe(
    'values',
    {
      meta: {
        justifies: [
          {
            id: "crush|src/decisions/values.decision.ts|values|0|member.type === 'MethodDefinition'",
            basis: 'da8c8db25a8c5ebc7bbbf1d306799849345488675c52cf01e505e96a479fd51c',
            reason: 'only a method definition is ever of the constructor kind, so the type check only narrows',
          },
          {
            id: "crush|src/decisions/values.decision.ts|values|2|callee.type === 'Identifier'",
            basis: '9237e799e9e193f5d8e3d9b0bf33e7a7ea4e958571af43aef7a7c016a86536a6',
            reason: 'a callee that is no identifier has no name, which no parameter binds',
          },
        ],
      },
    },
    () => {
      it('a class with a member that is no constructor has no super call to fork on', { meta: { steps: 2657 } }, () => {
        expect(keysOf('superCall', 'class A extends B { m() {} x = 1 }')).toEqual([])
      })
    },
  )

  it('an await using declaration disposes too', { meta: { steps: 2297 } }, () => {
    expect(keysOf('dispose', 'async () => { await using r = open() }')).toEqual(['L1C14'])
  })

  it('a let declaration disposes nothing', { meta: { steps: 1222 } }, () => {
    expect(keysOf('dispose', 'let r = open()')).toEqual([])
  })

  it('a read of a public member forks on no private brand', { meta: { steps: 966 } }, () => {
    expect(keysOf('privateBrand', 'o.x')).toEqual([])
  })

  describe(
    'propertyNameOf',
    {
      meta: {
        justifies: [
          {
            id: "tell|src/decisions/decide.ts|propertyNameOf|0|''",
            basis: 'e32f1fa7be09b271ba8b208512eed7843cd7e2c0a8ab2d1b94216ac33c0b2900',
            reason: 'no method set holds an empty or any other made-up name, so every fallback answers that no method is named',
          },
        ],
      },
    },
    () => {
      it('a method that never finds nothing forks on no not-found result', { meta: { steps: 1426 } }, () => {
        expect(keysOf('notFound', 'xs.map(f)')).toEqual([])
      })
    },
  )

  it('a not or a typeof coerces nothing', { meta: { steps: 1499 } }, () => {
    expect(keysOf('coerce', '!a; typeof a')).toEqual([])
  })

  it('a template with nothing interpolated coerces nothing', { meta: { steps: 1154 } }, () => {
    expect(keysOf('coerce', 'x = `a`')).toEqual([])
  })

  it('an await forks on its promise rejecting', { meta: { steps: 1185 } }, () => {
    expect(keysOf('await', 'async () => await p')).toEqual(['L1C12'])
  })
})
