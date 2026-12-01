// oxlint-disable typescript/no-unsafe-call -- this file handles values the code under test makes, passes or throws, which no static type names
import { compileFunction } from 'node:vm'
import { describe, expect, it } from 'vite-plus/test'
import { bindingsOf } from '../graph/cfg/cfg.ts'
import { pathsOf } from '../graph/cfg/paths.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { argumentsPattern, awaitPattern, placeholderPattern, pluginSitesOf, removalOf } from './forks.operations.ts'
import type { ForkPlugin } from './forks.schema.ts'
import { dataOf } from '../utils/safe.testing.ts'

// A test-only plugin of the throws kind: `attempt` runs the function it is handed and reports whether it threw, and its removal runs it unguarded.
const attempt: ForkPlugin = { name: 'attempt', export: { module: 'src/fake.ts', name: 'attempt' }, arity: 1, removals: ['({ data: $0(), error: null })'] }

// A test-only plugin of the refuses kind: `need` hands back its value or refuses a missing one, and its removals take the value unchecked or drop it.
const need: ForkPlugin = { name: 'need', export: { module: 'src/fake.ts', name: 'need' }, arity: 2, removals: ['$0', 'undefined'] }

const fake = 'export const attempt = <T>(fn: () => T) => ({ data: fn(), error: null })\nexport const need = <T>(value: T | undefined, what: string): T => value as T\n'

// The plugin sites of `src/a.ts` among the given project files, each as its call and the text replacing it, or the refusal's message.
const sitesIn = (files: Record<string, string>, plugins: ForkPlugin[]): string[] | string => {
  const project = new Map(Object.entries(files).map(([path, source]) => [path, parsedOf(source, path).program]))
  const source = files['src/a.ts'] ?? ''
  const parsed = parsedOf(source, 'src/a.ts')
  const resolve = (from: string, specifier: string): string | null => {
    const path = `${from.split('/').slice(0, -1).join('/')}/${specifier.slice(2)}`
    return specifier.startsWith('./') && files[path] !== undefined ? path : null
  }
  const { data: sites, error } = pluginSitesOf({ path: 'src/a.ts', source, parsed, project, bindings: bindingsOf(dataOf(pathsOf(parsed))), forks: { plugins, resolve } })
  if (error) return error.message
  return sites.map(({ start, end, replacement, shown }) => `${source.slice(start, end)} > ${replacement} (${shown})`)
}

describe('removalOf', () => {
  it('puts each argument in its place, parenthesized, inside a parenthesized removal, when each is used once in order', { meta: { steps: 23 } }, () => {
    expect(removalOf({ removal: '$0.get($1)', receiver: null, args: ['m', 'k'] }).data).toBe('((m).get((k)))')
  })

  it('evaluates an argument the removal leaves out first, so its work still runs, when it comes before every argument the removal uses', { meta: { steps: 15 } }, () => {
    expect(removalOf({ removal: '$1', receiver: null, args: ['g()', 'a'] }).data).toBe('((g()), (a))')
  })

  it('binds every argument to a temporary when one the removal leaves out comes after one it uses, so none runs out of its written order', { meta: { steps: 12 } }, () => {
    expect(removalOf({ removal: '$0', receiver: null, args: ['first()', 'second()'] }).data).toBe('((__a0, __a1) => ((__a0)))(first(), second())')
  })

  it('binds an argument used twice, or out of order, to a temporary, so each is evaluated once in its written order', { meta: { steps: 35 } }, () => {
    const removals = [removalOf({ removal: '$0 + $0', receiver: null, args: ['g()'] }), removalOf({ removal: '$1($0)', receiver: null, args: ['a', 'f'] })]
    expect(removals.map(({ data }) => data)).toEqual(['((__a0) => ((__a0) + (__a0)))(g())', '((__a0, __a1) => ((__a1)((__a0))))(a, f)'])
  })

  it('evaluates every argument exactly once whatever the removal does with it', { meta: { steps: 19 } }, () => {
    const calls: string[] = []
    const note = (name: string): string => {
      calls.push(name)
      return name
    }
    const { data: rendered } = removalOf({ removal: '[$1, $1]', receiver: null, args: ["note('a')", "note('b')"] })
    const value: unknown = compileFunction(`return ${rendered}`, ['note'])(note)
    expect({ value, calls }).toEqual({ value: ['b', 'b'], calls: ['a', 'b'] })
  })

  it("puts a method call's receiver where the removal names it, before its arguments", { meta: { steps: 24 } }, () => {
    expect(removalOf({ removal: '$this.at($0)', receiver: 'list', args: ['i'] }).data).toBe('((list).at((i)))')
  })

  it('awaits a removal that awaits, through an async temporary', { meta: { steps: 17 } }, () => {
    expect(removalOf({ removal: 'await $0 ?? await $0', receiver: null, args: ['p'] }).data).toBe('(await (async (__a0) => (await (__a0) ?? await (__a0)))(p))')
  })

  it('refuses a placeholder past the arguments the call passes as a refused fork', { meta: { steps: 7 } }, () => {
    const { error } = removalOf({ removal: '$2', receiver: null, args: ['a'] })
    expect(error?.message).toBe('names $2, but the call passes 1 argument')
  })
})

describe('placeholderPattern', () => {
  it('matches an argument placeholder and the receiver, never a dollar inside a name', { meta: { steps: 0 } }, () => {
    expect(['$0', '$12', '$this', 'a$0', '$thisValue'].map((text) => text.match(placeholderPattern)?.join(',') ?? '')).toEqual(['$0', '$12', '$this', '', ''])
  })
})

describe('pluginSitesOf', () => {
  it("replaces a call of a plugin's export with each removal it declares", { meta: { steps: 4671, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    const sites = sitesIn({ 'src/fake.ts': fake, 'src/a.ts': "import { attempt, need } from './fake.ts'\nexport const f = (v: number | undefined) => [attempt(() => v), need(v, 'v')]\n" }, [attempt, need])
    expect(sites).toEqual(['attempt(() => v) > (({ data: (() => v)(), error: null })) (({ data: (() => v)(), error: null }))', "need(v, 'v') > ((__a0, __a1) => ((__a0)))(v, 'v') ((v))", "need(v, 'v') > ((v), ('v'), undefined) (undefined)"])
  })

  it('follows a renamed import and a module passing the export on, never a local function of the same name', { meta: { steps: 6615, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    const relay = "export { need as require } from './fake.ts'\n"
    const source = "import { need as must } from './fake.ts'\nimport { require } from './relay.ts'\nconst need = (v: number) => v\nexport const f = (v: number) => [must(v, 'a'), require(v, 'b'), need(v)]\n"
    expect(sitesIn({ 'src/fake.ts': fake, 'src/relay.ts': relay, 'src/a.ts': source }, [{ ...need, removals: ['$1'] }])).toEqual(["must(v, 'a') > ((v), ('a')) (('a'))", "require(v, 'b') > ((v), ('b')) (('b'))"])
  })

  it("puts a method call's receiver in its removal, for an export named as a binding's method", { meta: { steps: 3089, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    const store = 'export const cache = { read: (key: string) => key }\n'
    const plugin: ForkPlugin = { name: 'read', export: { module: 'src/store.ts', name: 'cache.read' }, arity: 1, removals: ['$this.read($0)'] }
    expect(sitesIn({ 'src/store.ts': store, 'src/a.ts': "import { cache } from './store.ts'\nexport const f = (k: string) => cache.read(k)\n" }, [plugin])).toEqual(['cache.read(k) > ((cache).read((k))) ((cache).read((k)))'])
  })

  it('refuses a plugin whose removal does not parse where it is applied, naming the plugin and the call', { meta: { steps: 2947, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    const broken: ForkPlugin = { ...need, removals: ['$0 +'] }
    const files = { 'src/fake.ts': fake, 'src/a.ts': "import { need } from './fake.ts'\nexport const f = (v: number) => need(v, 'v')\n" }
    expect(sitesIn(files, [broken])).toBe("fork plugin need's removal `$0 +` does not parse where it is applied at src/a.ts:2 `need(v, 'v')`")
  })
})

describe('pluginSitesOf where the call sits', () => {
  // The sites, or the refusal, of a `need` plugin whose one removal is `removal`, applied to the one call inside `body`.
  const appliedIn = (removal: string, body: string): string[] | string => sitesIn({ 'src/fake.ts': fake, 'src/a.ts': `import { need } from './fake.ts'\n${body}\n` }, [{ ...need, removals: [removal] }])

  it('applies a removal that awaits inside an async function', { meta: { steps: 2957, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    expect(appliedIn('await $0', "export const f = async (v: number) => need(v, 'v')")).toEqual(["need(v, 'v') > (await (async (__a0, __a1) => (await (__a0)))(v, 'v')) (await (v))"])
  })

  it('refuses a removal that awaits inside a function that is not async, naming the call', { meta: { steps: 2947, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    expect(appliedIn('await $0', "export const f = (v: number) => need(v, 'v')")).toBe("fork plugin need's removal `await $0` does not parse where it is applied at src/a.ts:2 `need(v, 'v')`")
  })

  it('refuses a removal that yields outside a generator', { meta: { steps: 3011, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    expect(appliedIn('(yield $1, $0)', "export function f(v: number) { return need(v, 'v') }")).toBe("fork plugin need's removal `(yield $1, $0)` does not parse where it is applied at src/a.ts:2 `need(v, 'v')`")
  })

  it('refuses a removal that reads super outside a method', { meta: { steps: 3011, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    expect(appliedIn('super.x ?? $1 ?? $0', "export function f(v: number) { return need(v, 'v') }")).toBe("fork plugin need's removal `super.x ?? $1 ?? $0` does not parse where it is applied at src/a.ts:2 `need(v, 'v')`")
  })

  it('refuses a removal that reads arguments where only arrow functions hold the call', { meta: { steps: 2961, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    expect(appliedIn('arguments.length ? $0 : $1', "export const f = (v: number) => need(v, 'v')")).toBe("fork plugin need's removal `arguments.length ? $0 : $1` reads arguments outside a function at src/a.ts:2 `need(v, 'v')`")
  })
})

describe('pluginSitesOf by argument count', () => {
  it('leaves alone a call passing another count of arguments than its plugin names, as the other form of a helper', { meta: { steps: 3742, stepsReason: 'it parses a file and a removal, which the lighter tests skip' } }, () => {
    const source = "import { need } from './fake.ts'\nexport const f = (v: number) => [need(v), need(v, 'v')]\n"
    expect(sitesIn({ 'src/fake.ts': fake, 'src/a.ts': source }, [{ ...need, removals: ['$1'] }])).toEqual(["need(v, 'v') > ((v), ('v')) (('v'))"])
  })
})

describe('awaitPattern', () => {
  it('matches an await and no name only holding the word', { meta: { steps: 0 } }, () => {
    expect(['await p', 'x + await p', 'awaited', 'myawait'].map((text) => awaitPattern.test(text))).toEqual([true, true, false, false])
  })
})

describe('argumentsPattern', () => {
  it('matches a read of arguments and no name only holding the word', { meta: { steps: 0 } }, () => {
    expect(['arguments.length', 'f(arguments)', 'argumentsOf', 'myarguments'].map((text) => argumentsPattern.test(text))).toEqual([true, true, false, false])
  })
})
