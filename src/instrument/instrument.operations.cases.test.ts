import { beforeAll, describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../utils/ast.testing.ts'
import { cfgOf } from '../graph/cfg/cfg.ts'
import { forksOf } from '../decisions/decisions.ts'
import { instrumented, preludeOf, unitsOf } from './instrument.operations.ts'
import type { Kind } from '../mutators/mutator.ts'
import { dataOf } from '../utils/safe.testing.ts'

let head = ''
beforeAll(() => {
  head = `${preludeOf('./counters.ts')}__m("a.ts");const __k = [];`
})

type Listed = [after: string, original: string, replacement: string, kind: Kind]

const instrumentedOf = (source: string, listed: Listed[], pointBase: number, siteBase: number): string => {
  const parsed = parsedOf(source, 'a.ts')
  const sites = listed.map(([after, original, replacement, kind]) => {
    const start = source.indexOf(original, source.indexOf(after) + after.length)
    return { start, end: start + original.length, replacement, kind }
  })
  return instrumented({ path: 'a.ts', source, parsed, forks: forksOf(dataOf(cfgOf({ source, parsed, project: new Map() })).decisions), sites, entries: [], pointBase, siteBase, counters: './counters.ts' })
}

// A source instrumented with its units' entry marks as well, numbered from 0 with its top level.
const enteredOf = (source: string, listed: Listed[]): string => {
  const parsed = parsedOf(source, 'a.ts')
  const sites = listed.map(([after, original, replacement, kind]) => {
    const start = source.indexOf(original, source.indexOf(after) + after.length)
    return { start, end: start + original.length, replacement, kind }
  })
  const cfg = dataOf(cfgOf({ source, parsed, project: new Map() }))
  const { entries } = unitsOf(source, parsed, cfg.paths, 0)
  return instrumented({ path: 'a.ts', source, parsed, forks: forksOf(cfg.decisions), sites, entries, pointBase: 0, siteBase: 0, counters: './counters.ts' })
}

describe('entries', () => {
  it('a block body marks its function entered first', { meta: { steps: 2822 } }, () => {
    expect(enteredOf('const f = (a) => { g(a) }', [])).toEqual(`${head}const f = (a) => {__e(1); g(a) }`)
  })

  it('an expression body marks its function entered before its value', { meta: { steps: 1718 } }, () => {
    expect(enteredOf('const f = (a) => a', [])).toEqual(`${head}const f = (a) => (__e(1), a)`)
  })

  it('an expression body a short-circuit fills closes after the short-circuit', { meta: { steps: 2671 } }, () => {
    expect(enteredOf('const f = (a, b) => a && b', [])).toEqual(`${head}const f = (a, b) => (__e(1), (__k[0] = (a), __t(0, __k[0]) ? (b) : __k[0]))`)
  })

  it('a function a switch replaces whole closes its mark inside the original the switch keeps', { meta: { steps: 1770 } }, () => {
    expect(enteredOf('const f = (a) => a\n', [['', '(a) => a', '() => undefined', 'expression']])).toEqual(`${head}const f = (__s(0) ? (() => undefined) : ((a) => (__e(1), a)))\n`)
  })

  it('an exported function is wrapped for capture around its entry mark', { meta: { steps: 2007 } }, () => {
    expect(enteredOf('export const f = (a) => a', [])).toEqual(`${head}export const f = __x("[\\"a.ts\\",\\"f\\"]", (a) => (__e(1), a))`)
  })

  it('an exported function a switch replaces whole keeps the switch inside its capture wrap', { meta: { steps: 2073 } }, () => {
    expect(enteredOf('export const f = (a) => a\n', [['', '(a) => a', '() => undefined', 'expression']])).toEqual(`${head}export const f = __x("[\\"a.ts\\",\\"f\\"]", (__s(0) ? (() => undefined) : ((a) => (__e(1), a))))\n`)
  })

  it('an exported value that is no function stays unwrapped', { meta: { steps: 1353 } }, () => {
    expect(enteredOf('export const n = 1', [])).toEqual(`${head}export const n = 1`)
  })

  it('an exported initialiser a call makes is wrapped whole, since it may hand back a function', { meta: { steps: 1916 } }, () => {
    expect(enteredOf('export const f = memo(g)', [])).toEqual(`${head}export const f = __x("[\\"a.ts\\",\\"f\\"]", memo(g))`)
  })

  it('an exported function declaration keeps itself and runs its body through the capture, so its identity and hoisting stay', { meta: { steps: 2084 } }, () => {
    expect(enteredOf('export function f(a) { return a }', [])).toEqual(`${head}export function f(a) {__e(1);return __b("[\\"a.ts\\",\\"f\\"]", arguments, () => { return a }) }`)
  })

  it('an exported async function declaration runs its body as an async arrow and drops its own async, so its promise settles as soon as the unwrapped one would', { meta: { steps: 2093 } }, () => {
    expect(enteredOf('export async function f(a) { return a }', [])).toEqual(`${head}export /* async */ function f(a) {__e(1);return __b("[\\"a.ts\\",\\"f\\"]", arguments, async () => { return a }) }`)
  })

  it('an exported generator declaration stays unwrapped, since its body cannot move into an arrow', { meta: { steps: 2314 } }, () => {
    expect(enteredOf('export function* f(a) { yield a }', [])).toEqual(`${head}export function* f(a) {__e(1); yield a }`)
  })

  it('an exported generator expression is wrapped where it is written, as a plain function expression is', { meta: { steps: 2752 } }, () => {
    expect(enteredOf('export const f = function* (a) { yield a }', [])).toEqual(`${head}export const f = __x("[\\"a.ts\\",\\"f\\"]", function* (a) {__e(1); yield a })`)
  })

  it('an exported function declaration whose body a switch replaces runs the original body through the capture inside the switch', { meta: { steps: 2143 } }, () => {
    expect(enteredOf('export function f(a) { return a }', [['', '{ return a }', '{}', 'block']])).toEqual(`${head}export function f(a) { if (!__s(0)) {__e(1);return __b("[\\"a.ts\\",\\"f\\"]", arguments, () => { return a }) } }`)
  })

  it('a named default function declaration is wrapped under the name default', { meta: { steps: 2061 } }, () => {
    expect(enteredOf('export default function f(a) { return a }', [])).toEqual(`${head}export default function f(a) {__e(1);return __b("[\\"a.ts\\",\\"default\\"]", arguments, () => { return a }) }`)
  })

  it('an anonymous default function declaration is wrapped under the name default', { meta: { steps: 1832 } }, () => {
    expect(enteredOf('export default function (a) { return a }', [])).toEqual(`${head}export default function (a) {__e(1);return __b("[\\"a.ts\\",\\"default\\"]", arguments, () => { return a }) }`)
  })

  it('a default export of a function expression is wrapped under the name default', { meta: { steps: 1321 } }, () => {
    expect(enteredOf('export default (a) => a', [])).toEqual(`${head}export default __x("[\\"a.ts\\",\\"default\\"]", (a) => (__e(1), a))`)
  })

  it('a function exported by a list is wrapped under the name it is exported as', { meta: { steps: 4279 } }, () => {
    expect(enteredOf('const f = (a) => a\nfunction g() {}\nexport { f as h, g }', [])).toEqual(
      `${head}const f = __x("[\\"a.ts\\",\\"h\\"]", (a) => (__e(1), a))\nfunction g() {__e(2);return __b("[\\"a.ts\\",\\"g\\"]", arguments, () => {}) }\nexport { f as h, g }`,
    )
  })

  it('a method marks itself, and a function it makes marks itself apart', { meta: { steps: 4560 } }, () => {
    expect(enteredOf('class A { m() { return [1].map((x) => x) } }', [])).toEqual(`${head}class A { m() {__e(1); return [1].map((x) => (__e(2), x)) } }`)
  })
})

describe('forks', () => {
  it('a plain test counts the side its value takes, and is never evaluated while forced', { meta: { steps: 3014 } }, () => {
    expect(instrumentedOf('const f = (a) => { if (a) g() }', [], 0, 0)).toEqual(`${head}const f = (a) => { if ((__n(0) ?? __t(0, (a)))) g() }`)
  })

  it('a counter numbers on from the point base', { meta: { steps: 3014 } }, () => {
    expect(instrumentedOf('const f = (a) => { if (a) g() }', [], 4, 0)).toEqual(`${head}const f = (a) => { if ((__n(4) ?? __t(4, (a)))) g() }`)
  })

  it('a ?? keeps its left value and decides by its presence', { meta: { steps: 2449 } }, () => {
    expect(instrumentedOf('const f = (a, b) => a ?? b', [], 0, 0)).toEqual(`${head}const f = (a, b) => (__k[0] = (a), __t(0, __k[0] != null) ? __k[0] : (b))`)
  })

  it('an && opening a statement runs its right side on its true side, behind a 0 so it never continues the line above', { meta: { steps: 3077 } }, () => {
    expect(instrumentedOf('const f = (a) => { a && g() }', [], 0, 0)).toEqual(`${head}const f = (a) => { 0, (__k[0] = (a), __t(0, __k[0]) ? (g()) : __k[0]) }`)
  })

  it('a computed ??= captures its object, key and value once before the right side runs', { meta: { steps: 3336 } }, () => {
    expect(instrumentedOf('const f = (o, k) => { o[k] ??= 2 }', [], 0, 0)).toEqual(
      `${head}const f = (o, k) => { 0, (__k[0] = ((__o, __p) => [__o, __p, __o[__p]])((o), globalThis.Reflect.ownKeys({ [k]: 0 })[0]), __t(0, __k[0][2] != null) ? __k[0][2] : (__k[0][0][__k[0][1]] = (2))) }`,
    )
  })

  it('a switch reads its discriminant once, each case compares against it and a default written last becomes a case', { meta: { steps: 4691 } }, () => {
    expect(instrumentedOf("const f = (s) => { switch (s.k) { case 1: return 'a'; default: return 'b' } }", [], 0, 0)).toEqual(
      `${head}const f = (s) => { { const __w19 = (s.k); switch (__w19) { case __c(0, (__w19), (1)): return 'a'; case __d(1, (__w19)): return 'b' } } }`,
    )
  })

  it('a default value passes through the runtime where it applies', { meta: { steps: 2200 } }, () => {
    expect(instrumentedOf('const f = (a = 1) => a', [], 0, 0)).toEqual(`${head}const f = (a = __v(0, (1))) => a`)
  })

  it('an optional link passes its object through the runtime', { meta: { steps: 2363 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.x', [], 0, 0)).toEqual(`${head}const f = (o) => __q(0, (o))?.x`)
  })

  it('an optional method call keeps its receiver and reads its method once', { meta: { steps: 2976 } }, () => {
    expect(instrumentedOf('const f = (o) => o.m?.(1)', [], 0, 0)).toEqual(
      `${head}const f = (o) => ((__r) => { const __m = __q(0, __r[1]); return __m === undefined ? undefined : (...__a) => globalThis.Reflect.apply(__m, __r[0], __a) })([(__k[0] = (o)), __k[0].m])?.(1)`,
    )
  })

  it('keeps a grouped receiver separate from a computed optional method', { meta: { steps: 3631 } }, () => {
    const code = instrumentedOf('const f = (o, k) => (o as object)[k]?.(1)', [], 0, 0)
    expect(code).toContain('[(__k[0] = ((o as object))), __k[0][k]]')
  })

  it('a chain of two optional links renders each link apart, its temporaries numbered past the forks', { meta: { steps: 2956 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.a?.b', [], 3, 0)).toEqual(`${head}const f = (o) => (__k[5] = (__q(4, (o))), __k[5] == null ? undefined : __q(3, (__k[5].a)))?.b`)
  })

  it('a file opening with comments keeps them ahead of the prelude', { meta: { steps: 1593 } }, () => {
    expect(instrumentedOf('// c\nconst f = (a) => a', [], 0, 0)).toEqual(`// c\n${head}const f = (a) => a`)
  })

  it('a file whose lines end in a bare carriage return keeps its leading comment ahead of the prelude', { meta: { steps: 1593 } }, () => {
    expect(instrumentedOf('// c\rconst f = (a) => a', [], 0, 0)).toEqual(`// c\r${head}const f = (a) => a`)
  })

  it('a file whose lines end in a bare carriage return keeps its shebang ahead of the prelude', { meta: { steps: 1590 } }, () => {
    expect(instrumentedOf('#!/usr/bin/env node\rconst f = (a) => a', [], 0, 0)).toEqual(`#!/usr/bin/env node\r${head}const f = (a) => a`)
  })

  it('a file opening with a decorator keeps it after the prelude, with the class it decorates', { meta: { steps: 1504 } }, () => {
    expect(instrumentedOf('// c\n@d export class A {}', [], 0, 0)).toEqual(`// c\n${head}@d export class A {}`)
  })

  it('a plain link between optional links reads on from the guarded value', { meta: { steps: 3381 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.a.b?.c', [], 0, 0)).toEqual(`${head}const f = (o) => (__k[2] = (__q(1, (o))), __k[2] == null ? undefined : __q(0, (__k[2].a.b)))?.c`)
  })

  it('a computed optional link keeps its key in brackets', { meta: { steps: 3229 } }, () => {
    expect(instrumentedOf('const f = (o, k) => o?.[k]?.c', [], 0, 0)).toEqual(`${head}const f = (o, k) => (__k[2] = (__q(1, (o))), __k[2] == null ? undefined : __q(0, (__k[2][k])))?.c`)
  })

  it('a call inside a chain is kept as a call on the guarded value', { meta: { steps: 3329 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.f()?.x', [], 0, 0)).toEqual(`${head}const f = (o) => (__k[2] = (__q(1, (o))), __k[2] == null ? undefined : __q(0, (__k[2].f())))?.x`)
  })

  it('an optional call on a plain callee guards the callee and drops its question mark', { meta: { steps: 3191 } }, () => {
    expect(instrumentedOf('const h = (g) => g?.(1)?.x', [], 0, 0)).toEqual(`${head}const h = (g) => (__k[2] = (__q(1, (g))), __k[2] == null ? undefined : __q(0, (__k[2](1))))?.x`)
  })

  it('a chain ending in an optional method call binds the method to the guarded receiver', { meta: { steps: 3582 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.a.m?.(1)', [], 0, 0)).toEqual(
      `${head}const f = (o) => (__k[2] = (__q(1, (o))), __k[2] == null ? undefined : ((__r) => { const __m = __q(0, __r[1]); return __m === undefined ? undefined : (...__a) => globalThis.Reflect.apply(__m, __r[0], __a) })([(__k[3] = (__k[2].a)), __k[3].m]))?.(1)`,
    )
  })

  it('a second optional link calling with no argument is a decision of its own, its method bound through its hook', { meta: { steps: 2884 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.a?.()', [], 0, 0)).toEqual(
      `${head}const f = (o) => (__k[2] = (__q(1, (o))), __k[2] == null ? undefined : ((__r) => { const __m = __q(0, __r[1]); return __m === undefined ? undefined : (...__a) => globalThis.Reflect.apply(__m, __r[0], __a) })([(__k[3] = (__k[2])), __k[3].a]))?.()`,
    )
  })

  it('a switch on a call has no decisions and is left as written', { meta: { steps: 3644 } }, () => {
    expect(instrumentedOf('const f = () => { switch (g()) { case 1: h() } }', [], 0, 0)).toEqual(`${head}const f = () => { switch (g()) { case 1: h() } }`)
  })

  it('a ??= on a property writes only when its target is absent', { meta: { steps: 3069 } }, () => {
    expect(instrumentedOf('const f = (o) => { o.x ??= 1 }', [], 0, 0)).toEqual(`${head}const f = (o) => { 0, (__t(0, (o.x) != null) ? (o.x) : (o.x = (1))) }`)
  })

  it('an &&= on a property writes only when its target holds', { meta: { steps: 3062 } }, () => {
    expect(instrumentedOf('const f = (o) => { o.x &&= 1 }', [], 0, 0)).toEqual(`${head}const f = (o) => { 0, (__t(0, (o.x)) ? (o.x = (1)) : (o.x)) }`)
  })

  it('a computed &&= writes its captured target only on its true side', { meta: { steps: 3329 } }, () => {
    expect(instrumentedOf('const f = (o, k) => { o[k] &&= 2 }', [], 0, 0)).toEqual(
      `${head}const f = (o, k) => { 0, (__k[0] = ((__o, __p) => [__o, __p, __o[__p]])((o), globalThis.Reflect.ownKeys({ [k]: 0 })[0]), __t(0, __k[0][2]) ? (__k[0][0][__k[0][1]] = (2)) : __k[0][2]) }`,
    )
  })

  it('a computed assignment and an optional method call on super keep super and this', { meta: { steps: 5843 } }, () => {
    expect(instrumentedOf('class A extends B { m(k) { super[k] ||= 1; return super.n?.(1) } }', [], 0, 0)).toEqual(
      `${head}class A extends B { m(k) { 0, (__k[0] = ((__p) => [this, __p, super[__p]])(globalThis.Reflect.ownKeys({ [k]: 0 })[0]), __t(0, __k[0][2]) ? __k[0][2] : (super[__k[0][1]] = (1))); return ((__r) => { const __m = __q(1, __r[1]); return __m === undefined ? undefined : (...__a) => globalThis.Reflect.apply(__m, __r[0], __a) })([this, super.n])?.(1) } }`,
    )
  })

  it('a short-circuit whose sides hold decisions renders each side with its own', { meta: { steps: 4053 } }, () => {
    expect(instrumentedOf('const f = (a, b) => a?.x || b?.y', [], 0, 0)).toEqual(`${head}const f = (a, b) => (__k[0] = (__q(1, (a))?.x), __t(0, __k[0]) ? __k[0] : (__q(2, (b))?.y))`)
  })

  it('a computed ??= renders decisions inside its key and its right side', { meta: { steps: 5294 } }, () => {
    expect(instrumentedOf('const f = (o, k, j, v, w) => { o[k ?? j] ??= v ?? w }', [], 0, 0)).toEqual(
      `${head}const f = (o, k, j, v, w) => { 0, (__k[0] = ((__o, __p) => [__o, __p, __o[__p]])((o), globalThis.Reflect.ownKeys({ [(__k[1] = (k), __t(1, __k[1] != null) ? __k[1] : (j))]: 0 })[0]), __t(0, __k[0][2] != null) ? __k[0][2] : (__k[0][0][__k[0][1]] = ((__k[2] = (v), __t(2, __k[2] != null) ? __k[2] : (w))))) }`,
    )
  })

  it('an optional call with no argument inside a chain binds its method through its own hook and guards the result', { meta: { steps: 3458 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.a?.()?.b', [], 0, 0)).toEqual(
      `${head}const f = (o) => (__k[3] = (__q(2, (o))), __k[3] == null ? undefined : (__k[5] = (((__r) => { const __m = __q(1, __r[1]); return __m === undefined ? undefined : (...__a) => globalThis.Reflect.apply(__m, __r[0], __a) })([(__k[4] = (__k[3])), __k[4].a])), __k[5] == null ? undefined : __q(0, (__k[5]()))))?.b`,
    )
  })

  it("a callback inside a chain keeps its own hook among the call's arguments", { meta: { steps: 4790 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.some((x) => { return x })?.b', [], 0, 0)).toEqual(`${head}const f = (o) => (__k[3] = (__q(1, (o))), __k[3] == null ? undefined : __q(0, (__k[3].some(__f(2, ((x) => { return x }))))))?.b`)
  })

  it('an optional method call on super inside a chain keeps this as its receiver', { meta: { steps: 4641 } }, () => {
    expect(instrumentedOf('class A extends B { m() { return super.m?.(1)?.x } }', [], 0, 0)).toEqual(
      `${head}class A extends B { m() { return (__k[3] = (((__r) => { const __m = __q(1, __r[1]); return __m === undefined ? undefined : (...__a) => globalThis.Reflect.apply(__m, __r[0], __a) })([this, super.m])), __k[3] == null ? undefined : __q(0, (__k[3](1))))?.x } }`,
    )
  })

  it('an optional call on a plain callee with no argument reads its callee through its hook before guarding it', { meta: { steps: 2920 } }, () => {
    expect(instrumentedOf('const f = (g) => g?.()?.x', [], 0, 0)).toEqual(`${head}const f = (g) => (__k[2] = (__q(1, (g))), __k[2] == null ? undefined : __q(0, (__k[2]())))?.x`)
  })
})

describe('sites', () => {
  it('an expression that does work is switched without weighing', { meta: { steps: 2233 } }, () => {
    expect(instrumentedOf('const f = (a) => g(a)', [['', 'g(a)', 'undefined', 'expression']], 0, 0)).toEqual(`${head}const f = (a) => (__s(0) ? (undefined) : (g(a)))`)
  })

  it('a switch numbers on from the site base', { meta: { steps: 2233 } }, () => {
    expect(instrumentedOf('const f = (a) => g(a)', [['', 'g(a)', 'undefined', 'expression']], 0, 3)).toEqual(`${head}const f = (a) => (__s(3) ? (undefined) : (g(a)))`)
  })

  it('a block is skipped while its switch is on', { meta: { steps: 2184 } }, () => {
    expect(instrumentedOf('const f = () => { g() }', [['', '{ g() }', '{}', 'block']], 0, 0)).toEqual(`${head}const f = () => { if (!__s(0)) { g() } }`)
  })

  it('a statement is skipped while its switch is on', { meta: { steps: 3037 } }, () => {
    expect(instrumentedOf('const f = () => { g(); h() }', [['', 'g();', '', 'statements']], 0, 0)).toEqual(`${head}const f = () => { if (!__s(0)) { g(); } h() }`)
  })

  it('a statement with a replacement runs it in its place', { meta: { steps: 3647 } }, () => {
    expect(instrumentedOf('const f = (xs) => { for (const x of xs) { break } }', [['', 'break', 'return', 'statements']], 0, 0)).toEqual(
      `${head}const f = (xs) => { { let __p0 = 0; for (const x of __o(0, (xs))) { __r(0, ++__p0); { if (!__s(0)) { break } else { return } } } } }`,
    )
  })

  it('a using declaration keeps its binding and leaves its resource unregistered while its switch is on', { meta: { steps: 2811 } }, () => {
    expect(instrumentedOf('const f = () => { using r = open() }', [['', 'using r = open()', 'const r = open()', 'disposal']], 0, 0)).toEqual(`${head}const f = () => { const r = open(); using __dispose0_0 = __s(0) ? undefined : r; }`)
  })

  it("a for loop's missing test reads as true until its switch is on", { meta: { steps: 1930 } }, () => {
    expect(instrumentedOf('const f = () => { for (;;) break }', [['for (;', '', 'false', 'expression']], 0, 0)).toEqual(`${head}const f = () => { for (;(__s(0) ? (false) : __w([0], () => [(false)], (true)));) break }`)
  })

  it('of two sites starting together the longer wraps the shorter, whichever is listed first, numbered from the site base', { meta: { steps: 3372 } }, () => {
    expect(
      instrumentedOf(
        'const f = (a, b, c) => a + b + c',
        [
          ['', 'a + b', 'a', 'expression'],
          ['', 'a + b + c', 'a', 'expression'],
        ],
        0,
        2,
      ),
    ).toEqual(`${head}const f = (a, b, c) => (__s(3) ? (a) : __w([3], () => [(a)], ((__s(2) ? (a) : __w([2], () => [(a)], (a + b))) + c)))`)
  })

  it('a site starting where another ends is no part of it', { meta: { steps: 2514 } }, () => {
    expect(
      instrumentedOf(
        'const f = (a, b) => a + b',
        [
          ['=> ', 'a', '1', 'expression'],
          ['=> a', ' + b', ' - b', 'expression'],
        ],
        0,
        0,
      ),
    ).toEqual(`${head}const f = (a, b) => (__s(0) ? (1) : __w([0], () => [(1)], (a)))(__s(1) ? ( - b) : __w([1], () => [( - b)], ( + b)))`)
  })

  it('a replacement that does work is not weighed beside a pure original', { meta: { steps: 2228 } }, () => {
    expect(instrumentedOf('const f = (a) => a + 1', [['', 'a + 1', 'g()', 'expression']], 0, 0)).toEqual(`${head}const f = (a) => (__s(0) ? (g()) : (a + 1))`)
  })

  it('two switches on one span try each in turn and weigh both', { meta: { steps: 2235 } }, () => {
    expect(
      instrumentedOf(
        'const f = (a) => a + 1',
        [
          ['', 'a + 1', 'a - 1', 'expression'],
          ['', 'a + 1', 'a', 'expression'],
        ],
        0,
        0,
      ),
    ).toEqual(`${head}const f = (a) => (__s(0) ? (a - 1) : __s(1) ? (a) : __w([0, 1], () => [(a - 1), (a)], (a + 1)))`)
  })

  it("a statement switch's own short-circuit is not a statement opening inside it", { meta: { steps: 3966 } }, () => {
    expect(instrumentedOf('const f = (a) => { a && g(); h() }', [['', 'a && g();', '', 'statements']], 0, 0)).toEqual(`${head}const f = (a) => { if (!__s(0)) { (__k[0] = (a), __t(0, __k[0]) ? (g()) : __k[0]); } h() }`)
  })

  it("a site in a switch's discriminant and one in a case body each render in place", { meta: { steps: 4200 } }, () => {
    expect(
      instrumentedOf(
        'const f = (o) => { switch (o.x) { case 1: return g() } }',
        [
          ['', 'o.x', '0', 'expression'],
          ['', 'g()', 'undefined', 'expression'],
        ],
        0,
        0,
      ),
    ).toEqual(`${head}const f = (o) => { { const __w19 = ((__s(0) ? (0) : (o.x))); switch (__w19) { case __c(0, (__w19), (1)): return (__s(1) ? (undefined) : (g())) } } }`)
  })

  it('an optional method call renders a site in its object and a decision in its key', { meta: { steps: 4550 } }, () => {
    expect(instrumentedOf('const f = (o, a, b) => o.p[a ?? b]?.(1)', [['', 'o.p', 'o', 'expression']], 0, 0)).toEqual(
      `${head}const f = (o, a, b) => ((__r) => { const __m = __q(0, __r[1]); return __m === undefined ? undefined : (...__a) => globalThis.Reflect.apply(__m, __r[0], __a) })([(__k[0] = ((__s(0) ? (o) : (o.p)))), __k[0][(__k[1] = (a), __t(1, __k[1] != null) ? __k[1] : (b))]])?.(1)`,
    )
  })

  it('a using declaration of several bindings keeps each, its type annotation included, with a hidden binding per resource', { meta: { steps: 4573 } }, () => {
    expect(instrumentedOf('const f = () => { using a: A = x(), b = y() }', [['', 'using a: A = x(), b = y()', 'const a: A = x(), b = y()', 'disposal']], 0, 0)).toEqual(
      `${head}const f = () => { const a: A = x(); using __dispose0_0 = __s(0) ? undefined : a; const b = y(); using __dispose0_1 = __s(0) ? undefined : b; }`,
    )
  })

  it('a disposal site over anything but a declaration is refused', { meta: { steps: 1727 } }, async () => {
    await expect(async () => instrumentedOf('const f = () => g()', [['', 'g()', 'undefined', 'disposal']], 0, 0)).rejects.toThrow('a disposal site must cover a declaration')
  })

  it('a conversion is weighed against its argument, which it reads once', { meta: { steps: 0 } }, () => {
    expect(instrumentedOf('const f = (x) => Number(x.a)', [['', 'Number(x.a)', 'x.a', 'expression']], 0, 0)).toEqual(`${head}const f = (x) => (__s(0) ? (x.a) : (__h(0, Number, (x.a))))`)
  })

  it("a source's own `__h` keeps its name, the counter taking another", { meta: { steps: 0 } }, () => {
    expect(instrumentedOf('const __h = 1; const f = (x) => Number(x)', [['', 'Number(x)', 'x', 'expression']], 0, 0)).toEqual(
      `${preludeOf('./counters.ts', '__r', '__h_')}__m("a.ts");const __k = [];const __h = 1; const f = (x) => (__s(0) ? (x) : (__h_(0, Number, (x))))`,
    )
  })

  it("a call of more than one argument keeps them all, its first standing in another mutant's place or not", { meta: { steps: 0 } }, () => {
    expect(instrumentedOf('const f = (Number, x) => Number(undefined, x())', [['', 'Number(undefined, x())', 'undefined', 'expression']], 0, 0)).toEqual(`${head}const f = (Number, x) => (__s(0) ? (undefined) : (Number(undefined, x())))`)
  })

  it('a conversion changed any other way is weighed as any code is', { meta: { steps: 0 } }, () => {
    expect(instrumentedOf('const f = (x) => Number(x.a)', [['', 'Number(x.a)', 'NaN', 'expression']], 0, 0)).toEqual(`${head}const f = (x) => (__s(0) ? (NaN) : (Number(x.a)))`)
  })

  it("a site in a computed assignment's object renders inside its capture", { meta: { steps: 3780 } }, () => {
    expect(instrumentedOf('const f = (o, k) => { o.p[k] ??= 1 }', [['', 'o.p', 'o', 'expression']], 0, 0)).toEqual(
      `${head}const f = (o, k) => { 0, (__k[0] = ((__o, __p) => [__o, __p, __o[__p]])(((__s(0) ? (o) : (o.p))), globalThis.Reflect.ownKeys({ [k]: 0 })[0]), __t(0, __k[0][2] != null) ? __k[0][2] : (__k[0][0][__k[0][1]] = (1))) }`,
    )
  })

  it("a for loop's sites render each once, in its head, its counted test, its update and its body", { meta: { steps: 5721 } }, () => {
    const listed: Listed[] = [
      ['let i = ', '0', '1', 'expression'],
      ['0; ', 'i < n', 'i <= n', 'expression'],
      ['n; ', 'i++', 'i--', 'expression'],
      [') ', 'g()', 'undefined', 'expression'],
    ]
    expect(instrumentedOf('const f = (n) => { for (let i = 0; i < n; i++) g() }', listed, 0, 0)).toEqual(
      `${head}const f = (n) => { { let __p0 = 0; for (let i = (__s(0) ? (1) : __w([0], () => [(1)], (0))); __l(0, __p0++) && ((__s(1) ? (i <= n) : __w([1], () => [(i <= n)], ((__n(0) ?? __t(0, (i < n))))))) && __r(0, __p0); (__s(2) ? (i--) : (i++))) 0, (__s(3) ? (undefined) : (g())) } }`,
    )
  })

  it("a while loop's sites render each once, in its counted test and in a body written against its parenthesis", { meta: { steps: 3790 } }, () => {
    const listed: Listed[] = [
      ['(n) => { while (', 'n > 1', 'n >= 1', 'expression'],
      ['1)', 'g()', 'undefined', 'expression'],
    ]
    expect(instrumentedOf('const f = (n) => { while (n > 1)g() }', listed, 0, 0)).toEqual(
      `${head}const f = (n) => { for (let __p0 = 0; __l(0, __p0++) && ((__s(0) ? (n >= 1) : __w([0], () => [(n >= 1)], ((__n(0) ?? __t(0, (n > 1))))))) && __r(0, __p0); )(__s(1) ? (undefined) : (g())) }`,
    )
  })

  it("a site on a chain's base renders at the start of the chain's first guard", { meta: { steps: 2963 } }, () => {
    expect(instrumentedOf('const f = (o) => o?.a?.b', [['=> ', 'o', 'p', 'expression']], 0, 0)).toEqual(
      `${head}const f = (o) => (__k[2] = (__q(1, ((__s(0) ? (p) : __w([0], () => [(p)], (o)))))), __k[2] == null ? undefined : __q(0, (__k[2].a)))?.b`,
    )
  })
})

describe('preludes', () => {
  it('the prelude imports every counter from the module it names', { meta: { steps: 2 } }, () => {
    expect(preludeOf('../.crush/counters.ts')).toEqual('import { __t, __n, __l, __r, __s, __w, __h, __c, __d, __o, __i, __v, __q, __f, __m, __e, __x, __b } from "../.crush/counters.ts";')
    expect(preludeOf('c', '__r_', '__h_')).toContain('__r as __r_, __s, __w, __h as __h_,')
  })
})

describe('units', () => {
  it("hashes an edit inside a function into that function's unit alone, never the unit around it", { meta: { steps: 2196 } }, () => {
    const source = "const f = () => g('a')\n"
    const parsed = parsedOf(source, 'a.ts')
    const { paths } = dataOf(cfgOf({ source, parsed, project: new Map() }))
    const at = source.indexOf("'a'")
    const hashesWith = (text: string): string[] => unitsOf(source, parsed, paths, 0, [{ start: at, end: at + 3, text }]).units.map(({ hash }) => hash)
    const [[top, own], [otherTop, otherOwn]] = [hashesWith("'b'"), hashesWith("'c'")]
    expect([top === otherTop, own === otherOwn]).toEqual([true, false])
  })
})
