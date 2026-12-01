import { describe, expect, it } from 'vite-plus/test'
import { itemAt } from '../../utils/ast.ts'
import { parsedOf } from '../../utils/ast.testing.ts'
import { type Cfg, cfgOf, type DecisionKind } from './cfg.ts'
import { pathsOf } from './paths.ts'
import { dataOf } from '../../utils/safe.testing.ts'

let parses = 0

const freshPath = (): string => `fresh-${parses++}.ts`

const cfgOfSource = (source: string): Cfg => dataOf(cfgOf({ source, parsed: parsedOf(source, freshPath()), project: new Map() }))

const keysOf = (kind: DecisionKind, source: string): string[] => {
  return cfgOfSource(source)
    .decisions.filter((decision) => decision.kind === kind)
    .map((decision) => decision.key)
}

describe('cfgOf', () => {
  it('binds each identifier to the node defining it, a parameter binding nothing', { meta: { steps: 2944 } }, () => {
    const { bindings } = cfgOfSource('const a = 1; const f = (p) => a + p')
    expect([...bindings].map(([identifier, definition]) => [identifier.start, definition.type, definition.start])).toEqual([
      [6, 'VariableDeclarator', 6],
      [19, 'VariableDeclarator', 19],
      [30, 'VariableDeclarator', 6],
    ])
  })

  it('returns the error of a tree its walk cannot read', { meta: { steps: 315 } }, () => {
    const parsed = parsedOf('a', freshPath())
    Reflect.set(itemAt(parsed.program.body, 0), 'type', 'Unknown')
    expect(cfgOf({ source: 'a', parsed, project: new Map() }).error?.message).toBe(`${parsed.path}: no child keys of a node`)
  })

  it('names the functions holding an offset, none at the top level', { meta: { steps: 2950 } }, () => {
    const { ownerOf } = cfgOfSource('const a = 1; const f = (p) => a + p')
    expect([ownerOf(0), ownerOf(30)]).toEqual(['', 'f'])
  })
})

describe('keys', () => {
  it('a plain member access has no optional decision', { meta: { steps: 1334 } }, () => {
    expect(keysOf('optional', 'x = a.b')).toEqual([])
  })

  it('a for await decision starts at the loop', { meta: { steps: 3398 } }, () => {
    expect(keysOf('forAwait', 'async () => { for await (const x of xs) f(x) }')).toEqual(['L1C14'])
  })

  it('a return in finally can override the pending completion', { meta: { steps: 3570 } }, () => {
    expect(keysOf('finallyOverride', 'const f = () => { try { g() } finally { return 1 } }')).toEqual(['L1C38'])
  })

  it('operands at the same test offset get distinct keys', { meta: { steps: 1937 } }, () => {
    expect(keysOf('operand', 'if (a && b) c()')).toEqual(['L1C0.0', 'L1C0.1'])
  })

  it('a catch forks on its try throwing', { meta: { steps: 2540 } }, () => {
    expect(keysOf('catch', 'try { f() } catch { g() }')).toEqual(['L1C12'])
  })

  it('a for of whose whole body is a break closes its iterator', { meta: { steps: 1674 } }, () => {
    expect(keysOf('iteratorClose', 'for (const x of xs) break')).toEqual(['L1C0'])
  })

  it('a break held by an inner loop leaves the for of open', { meta: { steps: 2562 } }, () => {
    expect(keysOf('iteratorClose', 'for (const x of xs) { while (x) break }')).toEqual([])
  })

  it('a spread and an array pattern run the iterator protocol', { meta: { steps: 2371 } }, () => {
    expect(keysOf('iterate', 'f(...xs); const [a] = ys')).toEqual(['L1C2', 'L1C16'])
  })

  it('an object pattern throws on null or undefined', { meta: { steps: 1598 } }, () => {
    expect(keysOf('destructure', 'const { a } = o')).toEqual(['L1C6'])
  })

  it('a call, a member read and a new may throw', { meta: { steps: 2389 } }, () => {
    expect(keysOf('mayThrow', 'f(); o.p; new F()')).toEqual(['L1C1', 'L1C7', 'L1C10'])
  })

  it('an operator and a template may call valueOf or toString', { meta: { steps: 2590 } }, () => {
    expect(keysOf('coerce', 'x = a + b; `${c}`')).toEqual(['L1C6', 'L1C11'])
  })

  it('a sign on a number literal coerces nothing', { meta: { steps: 2208 } }, () => {
    expect(keysOf('coerce', 'x = -1; y = -a')).toEqual(['L1C12'])
  })

  it('a yield forks on how its generator resumes', { meta: { steps: 1614 } }, () => {
    expect(keysOf('yield', 'function* g() { yield 1 }')).toEqual(['L1C16'])
  })

  it('a non-null assertion hides a null path at its bang', { meta: { steps: 1193 } }, () => {
    expect(keysOf('nonNull', 'a!.b')).toEqual(['L1C1'])
  })

  it('a lookup method forks on finding nothing', { meta: { steps: 1439 } }, () => {
    expect(keysOf('notFound', 'xs.find(f)')).toEqual(['L1C7'])
  })

  it('a number parser and Math max fork on an odd result', { meta: { steps: 2623 } }, () => {
    expect(keysOf('oddResult', 'parseInt(s); Math.max(...xs)')).toEqual(['L1C8', 'L1C21'])
  })

  it('a call of a parameter runs whatever code the caller passed', { meta: { steps: 1890 } }, () => {
    expect(keysOf('dispatch', 'const f = (g) => g()')).toEqual(['L1C18'])
  })

  it('a derived constructor forks on calling super', { meta: { steps: 2815 } }, () => {
    expect(keysOf('superCall', 'class A extends B { constructor() { super() } }')).toEqual(['L1C20'])
  })

  it('a private member read forks on the object having the field', { meta: { steps: 3579 } }, () => {
    expect(keysOf('privateBrand', 'class A { #x = 1; m(o) { return o.#x } }')).toEqual(['L1C34'])
  })

  it('a using declaration disposes its value on every exit', { meta: { steps: 1234 } }, () => {
    expect(keysOf('dispose', 'using r = open()')).toEqual(['L1C0'])
  })

  it('splits no test chain into short-circuits of its own, however its groups nest', { meta: { steps: 2454 } }, () => {
    expect(keysOf('short', 'if ((a || b) && c) d()')).toEqual([])
  })
})

const sidesOf = (kind: DecisionKind, source: string): { true: string[] | undefined; false: string[] | undefined } => {
  const parsed = parsedOf(source, freshPath())
  const { paths, decisions } = dataOf(cfgOf({ source, parsed, project: new Map() }))
  const { graphs } = paths
  const byId = new Map(graphs.flatMap((graph) => graph.segments.map((segment) => [segment.id, segment])))
  const textOf = (id: string): string => {
    const [first] = byId.get(id)?.nodes ?? []
    return first ? source.slice(first.start, first.end) : ''
  }

  const decision = decisions.find((each) => each.kind === kind)
  return { true: decision?.sides.true.map(textOf), false: decision?.sides.false.map(textOf) }
}

describe('sided', () => {
  it('a for of binds its item on true and leaves the loop on false', { meta: { steps: 3149 } }, () => {
    expect(sidesOf('forOf', 'for (const x of xs) f(x); g()')).toEqual({ true: ['const x'], false: ['g()'] })
  })

  it('a do while runs its body again on its true side', { meta: { steps: 2124 } }, () => {
    expect(sidesOf('doWhile', 'do b(); while (a); c()')).toEqual({ true: ['b();'], false: ['c()'] })
  })

  it('a for test enters the body on true and leaves the loop on false', { meta: { steps: 2182 } }, () => {
    expect(sidesOf('for', 'for (;a;) b(); c()')).toEqual({ true: ['b();'], false: ['c()'] })
  })

  it('an operand left of && goes on to the right side when true and past the test when false', { meta: { steps: 1937 } }, () => {
    expect(sidesOf('operand', 'if (a && b) c()')).toEqual({ true: ['b'], false: [''] })
  })

  it('an operand left of || runs the consequent when true and goes on to the right side when false', { meta: { steps: 2653 } }, () => {
    expect(sidesOf('operand', 'if (a || b) c(); else d()')).toEqual({ true: ['c();'], false: ['b'] })
  })

  it('an if inside a finally forks on each path through it, the normal one and the throwing one', { meta: { steps: 3850 } }, () => {
    expect(sidesOf('if', 'try { f() } finally { if (a) b(); c() }')).toEqual({ true: ['b();', 'b();'], false: ['c()', 'c()'] })
  })

  it('a constant loop test has one way on, so no side starts anywhere', { meta: { steps: 1385 } }, () => {
    expect(sidesOf('while', 'while (true) b()')).toEqual({ true: [], false: [] })
  })

  it('a for in binds its key on its true side', { meta: { steps: 3028 } }, () => {
    expect(sidesOf('forIn', 'for (const k in o) f(k); g()')).toEqual({ true: ['const k'], false: ['g()'] })
  })

  it('an &&= assigns on its true side, the left side holding', { meta: { steps: 1089 } }, () => {
    expect(sidesOf('logicalAssign', 'a &&= b')).toEqual({ true: ['b'], false: [''] })
  })

  it('an if with an else starts each side at its own branch', { meta: { steps: 2090 } }, () => {
    expect(sidesOf('if', 'if (a) b(); else c()')).toEqual({ true: ['b();'], false: ['c()'] })
  })

  it('an if whose test is an || chain counts no operand after the first among its sides', { meta: { steps: 2653 } }, () => {
    expect(sidesOf('if', 'if (a || b) c(); else d()')).toEqual({ true: ['c();'], false: ['d()'] })
  })

  it('a ternary runs its consequent on its true side', { meta: { steps: 1777 } }, () => {
    expect(sidesOf('ternary', 'x = a ? b : c')).toEqual({ true: ['b'], false: ['c'] })
  })

  it('an && runs its right side on its true side', { meta: { steps: 1499 } }, () => {
    expect(sidesOf('short', 'x = a && b')).toEqual({ true: ['b'], false: [''] })
  })

  it('an || runs its right side on its false side', { meta: { steps: 1499 } }, () => {
    expect(sidesOf('short', 'x = a || b')).toEqual({ true: [''], false: ['b'] })
  })

  it('a while runs its body on its true side', { meta: { steps: 2138 } }, () => {
    expect(sidesOf('while', 'while (a) b(); c()')).toEqual({ true: ['b();'], false: ['c()'] })
  })

  it('a fork leading nowhere the marker runs is no side of the test, as a throw from the last operand into a catch', { meta: { steps: 4021 } }, () => {
    expect(sidesOf('if', 'try { if (b && o.p) s() } catch { t() }')).toEqual({ true: ['s()'], false: [''] })
  })

  it('an optional call runs its arguments on its true side, the callee present', { meta: { steps: 1754 } }, () => {
    expect(sidesOf('optional', 'x = f?.(a)')).toEqual({ true: ['a'], false: [''] })
  })

  it('an optional chain runs its rest on its true side, the object present', { meta: { steps: 1632 } }, () => {
    expect(sidesOf('optional', 'x = a?.b')).toEqual({ true: ['b'], false: [''] })
  })

  it('a nullish assignment evaluates its right side only for a nullish left side', { meta: { steps: 1096 } }, () => {
    expect(sidesOf('logicalAssign', 'a ??= b')).toEqual({ true: [''], false: ['b'] })
  })

  it('a default value runs its value on its true side and goes straight on when given one', { meta: { steps: 2083 } }, () => {
    expect(sidesOf('valueDefault', 'const f = (a = 1) => a')).toEqual({ true: ['1'], false: ['a'] })
  })
})

const loopsBackOf = (source: string): boolean => dataOf(pathsOf(parsedOf(source, freshPath()))).graphs.some((graph) => graph.segments.some((segment) => segment.loops.length > 0))

describe('loops', () => {
  it('records a loop back to its test', { meta: { steps: 1016 } }, () => {
    expect(loopsBackOf('while (a) b()')).toEqual(true)
  })
})

const caseSidesOf = (source: string): { true: string[]; false: string[] }[] => {
  const parsed = parsedOf(source, freshPath())
  const { paths, decisions } = dataOf(cfgOf({ source, parsed, project: new Map() }))
  const { graphs } = paths
  const byId = new Map(graphs.flatMap((graph) => graph.segments.map((segment) => [segment.id, segment])))
  const textOf = (id: string): string => {
    const [first] = byId.get(id)?.nodes ?? []
    return first ? source.slice(first.start, first.end) : ''
  }

  return decisions.filter((decision) => decision.kind === 'case').map((decision) => ({ true: decision.sides.true.map(textOf), false: decision.sides.false.map(textOf) }))
}

describe('caseSides', () => {
  it('an empty case falls through to the first statement of a case after it, not of one before it', { meta: { steps: 3535 } }, () => {
    expect(caseSidesOf('switch (k) { case 1: f(); case 2: case 3: g() }')).toEqual([
      { true: ['f();'], false: ['case 2:'] },
      { true: ['g()'], false: ['case 3: g()'] },
      { true: ['g()'], false: [''] },
    ])
  })
})

describe('sites', () => {
  it('mutation sites lie only inside functions, never in top-level code', { meta: { steps: 2870 } }, () => {
    expect([...new Set(cfgOfSource('a + b; const f = () => a + b').sites.map((site) => site.owner))]).toEqual(['f'])
  })

  it("a node of a type some rule names takes that type's rules and the rules for every type, in mutator order", { meta: { steps: 1535 } }, () => {
    expect(cfgOfSource('const f = (): number => 1').sites.map(({ mutator }) => mutator)).toEqual(['NumberLiteral', 'EmptyReturn', 'Outcome'])
  })

  it('a node of a type no rule names takes only the rules for every type', { meta: { steps: 1550 } }, () => {
    expect(cfgOfSource('const f = (): number => x').sites.map(({ mutator }) => mutator)).toEqual(['EmptyReturn', 'Outcome'])
  })

  it("a node whose type a mutator's rule names takes every mutator's rules for it in mutator order", { meta: { steps: 1817 } }, () => {
    expect(cfgOfSource('const f = (): boolean => !a').sites.map(({ mutator }) => mutator)).toEqual(['BooleanLiteral', 'EmptyReturn', 'EmptyReturn', 'Outcome'])
  })
})
