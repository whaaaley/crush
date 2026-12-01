import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../../utils/ast.testing.ts'
import { declaredFunctionsOf, type Entry, entriesOf } from './entries.ts'
import { pathsOf } from './paths.ts'
import { dataOf } from '../../utils/safe.testing.ts'

let parses = 0

const entriesFor = (source: string): Entry[] => {
  const parsed = parsedOf(source, `entries-${parses++}.ts`)
  return entriesOf(source, parsed, dataOf(pathsOf(parsed)))
}

describe('entered', () => {
  it('each declarator of one exported declaration declares its own entry', { meta: { steps: 1821 } }, () => {
    expect(entriesFor('export const a = () => 1, b = () => 2')).toEqual([
      { kind: 'export', name: 'a', key: 'L1C17' },
      { kind: 'export', name: 'b', key: 'L1C30' },
    ])
  })

  it("a default export's fetch handler counts after its other properties", { meta: { steps: 2220, answers: 'crush|src/graph/cfg/entries.ts|entriesOf|0|declaration.properties' } }, () => {
    expect(entriesFor('function handle(){}; export default {name: 1, fetch:handle}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C0' }])
  })

  it('an exported value that is no function declares no entry', { meta: { steps: 965 } }, () => {
    expect(entriesFor('export const n = 1')).toEqual([])
  })

  it('a mutable binding initialized directly with a function keeps that function key', { meta: { steps: 1850 } }, () => {
    expect(entriesFor('let handle = () => 1; export default {fetch:handle}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C13' }])
  })

  it('a mutable alias is kept at the entry name instead of followed', { meta: { steps: 2530 } }, () => {
    expect(entriesFor('const handle = () => 1; let next = handle; export default {fetch:next}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C65' }])
  })

  it('a function declaration used as a handler keeps its declaration key', { meta: { steps: 1730 } }, () => {
    expect(entriesFor('function handle(){}; export default {fetch:handle}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C0' }])
  })

  describe(
    'entriesOf.handlerOf',
    {
      meta: {
        justifies: [
          {
            id: "crush|src/graph/cfg/entries.ts|staticKeyOf|0|key.type === 'Identifier'",
            basis: 'acfdc52f099f864ac0ad48185943ad91ea1372b030afaeb02260dc4dd80ff677',
            reason: 'a key outside brackets that is no literal is a name, so the test only narrows its type',
          },
          {
            id: "same-result|src/graph/cfg/entries.ts|declaredFunctionsOf|0|id.type === 'Identifier'",
            basis: '5420bdd0d8794a6a5e51a9858c6fc16e0dfc95da8ee1aa1fda3dbe98ac77678c',
            reason: 'a value that is no function, a pattern and any other statement each name no function, so the ways to give none agree',
          },
          {
            id: 'same-result|src/graph/cfg/entries.ts|declaredFunctionsOf|0|init',
            basis: '4ad3e97bced1bf5aebcc9fb74ebf7c1ae9fdab8a68a8de14a5a55bb961b9c600',
            reason: 'a value that is no function, a pattern and any other statement each name no function, so the ways to give none agree',
          },
          {
            id: "same-result|src/graph/cfg/entries.ts|declaredFunctionsOf|0|declaration.type !== 'VariableDeclaration'",
            basis: 'fe296f36eff2f2c1ffb4085def0a2ce1dc5f5eb500941cb34cf0174aab9fdce6',
            reason: 'a value that is no function, a pattern and any other statement each name no function, so the ways to give none agree',
          },
          {
            id: "same-result|src/graph/cfg/entries.ts|declaredFunctionsOf|0|declaration.type === 'FunctionDeclaration'",
            basis: '7caee8eea6a28c2225a104666a4aa9c06951dca78d19c3fe34e2a053da5a4d76',
            reason: 'a value that is no function, a pattern and any other statement each name no function, so the ways to give none agree',
          },
          {
            id: "crush|src/graph/cfg/entries.ts|entriesOf.handlerOf|1|definition.type !== 'VariableDeclarator'",
            basis: 'f334cadd0055b366b425c1f68b4f6f7a0ad187eda6b90ba441ec2f94fca7fb0a',
            reason: 'a binding node that is no declarator has no initializer, so leaving out this guard takes the missing-initializer return; it only narrows the type',
          },
        ],
      },
    },
    () => {
      it('a const alias of a local handler keeps the original function key', { meta: { steps: 2539 } }, () => {
        expect(entriesFor('const handle = () => 1; const next = handle; export default {fetch:next}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C15' }])
      })
    },
  )

  it('a parameter written in its function is no declared handler', { meta: { steps: 1747 } }, () => {
    expect(entriesFor('const f = (p) => { p = 1 }')).toEqual([])
  })

  it('a handler whose function name is written again keeps its own span', { meta: { steps: 2235 } }, () => {
    expect(entriesFor('function handle() {}\nhandle = other\nexport default { fetch: handle }')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L3C24' }])
  })

  it('an entry handler parameter keeps the handler name span', { meta: { steps: 2369 } }, () => {
    expect(entriesFor('function factory(handle){ return {read:p.query(handle)} }')).toEqual([{ kind: 'procedure', name: 'read', key: 'L1C47' }])
  })

  it('a handler assigned after initialization keeps the entry at its name', { meta: { steps: 2519 } }, () => {
    expect(entriesFor('let handle = () => 1; handle = other; export default {fetch:handle}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C60' }])
  })

  it('a handler assigned before its declaration keeps the entry at its name', { meta: { steps: 2519 } }, () => {
    expect(entriesFor('handle = other; let handle = () => 1; export default {fetch:handle}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C60' }])
  })

  it('a handler binding with no initializer keeps the entry at its name', { meta: { steps: 1496 } }, () => {
    expect(entriesFor('let handle; export default {fetch:handle}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C34' }])
  })

  it('cyclic handler aliases stop at the entry name', { meta: { steps: 2394 } }, () => {
    expect(entriesFor('const a=b; const b=a; export default {fetch:a}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C44' }])
  })

  it('an unbound handler name still gives an entry', { meta: { steps: 1011 } }, () => {
    expect(entriesFor('export default {fetch:missing}')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C22' }])
  })

  it('a named local handler shares its function key across fetch, procedure and tool entries', { meta: { steps: 4891 } }, () => {
    expect(entriesFor("const handle = () => 1; export default { fetch: handle }; const r = { read: p.query(handle) }; server.tool('read', handle)")).toEqual([
      { kind: 'fetch', name: 'fetch', key: 'L1C15' },
      { kind: 'procedure', name: 'read', key: 'L1C15' },
      { kind: 'tool', name: 'read', key: 'L1C15' },
    ])
  })

  it('an imported handler keeps the entry at its name', { meta: { steps: 1663 } }, () => {
    expect(entriesFor("import handle from 'm'; export default { fetch: handle }")).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C48' }])
  })

  it('a runtime handler keeps the entry at its name', { meta: { steps: 1873 } }, () => {
    expect(entriesFor('const handle = make(); export default { fetch: handle }')).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C47' }])
  })

  it('computed method names do not declare statically named procedures or tools', { meta: { steps: 3483 } }, () => {
    expect(entriesFor("const r = { x: p[query](() => 1) }; server[tool]('x', () => 1)")).toEqual([])
  })

  it('a function exported by name is an entry, as a declaration or a const', { meta: { steps: 1903 } }, () => {
    expect(entriesFor('export function a() {}\nexport const b = () => 1')).toEqual([
      { kind: 'export', name: 'a', key: 'L1C7' },
      { kind: 'export', name: 'b', key: 'L2C17' },
    ])
  })

  it('each public method of an exported class is an entry, its constructor and private members not', { meta: { steps: 2939 } }, () => {
    expect(entriesFor('export default class A { constructor() {} #hidden() {} run() {} }')).toEqual([{ kind: 'method', name: 'run', key: 'L1C58' }])
  })

  it('a default function is an entry by the name default', { meta: { steps: 666 } }, () => {
    expect(entriesFor('export default () => 1')).toEqual([{ kind: 'default', name: 'default', key: 'L1C15' }])
  })

  it("a tool's registration is a tool by its name, keyed where its handler starts", { meta: { steps: 2323 } }, () => {
    expect(entriesFor("server.registerTool('search', { title: 'x' }, (input) => input)")).toEqual([{ kind: 'tool', name: 'search', key: 'L1C46' }])
  })

  it('a builder with no procedure end, a tool named by a variable or a number, a registration with no handler and one with no arguments make no entry', { meta: { steps: 7717 } }, () => {
    expect(entriesFor("const r = t.router({ x: p.input(s) }); server.tool(name, (i) => i); server.tool(1, (i) => i); server.tool('a', {}); server.tool()")).toEqual([])
  })

  it("a default class expression's methods are entries, and a class field is not", { meta: { steps: 1943 } }, () => {
    expect(entriesFor('export default (class { x = 1; run() {} })')).toEqual([{ kind: 'method', name: 'run', key: 'L1C34' }])
  })

  it("a default object's spread, computed key or other name is no fetch", { meta: { steps: 1962 } }, () => {
    expect(entriesFor('export default { ...a, [fetch]: f, run: h }')).toEqual([])
  })

  it("a default object's quoted fetch key is a Worker's entry, as JavaScript reads it as the same key", { meta: { steps: 1350 } }, () => {
    expect(entriesFor("export default { 'fetch': (r) => r }")).toEqual([{ kind: 'fetch', name: 'fetch', key: 'L1C26' }])
  })

  it("an abstract class's abstract method is no entry, since no call reaches a body it lacks", { meta: { steps: 1690 } }, () => {
    expect(entriesFor('export abstract class A { abstract run(): void }')).toEqual([])
  })

  describe(
    'entriesOf.methodsOf',
    {
      meta: {
        justifies: [
          {
            id: "crush|src/graph/cfg/entries.ts|entriesOf.methodsOf|0|member.type === 'MethodDefinition'",
            basis: '7c57675dc2f8ebf5953ceb33643e1f46e9d17acd76744ddf043ba7b4958ec43a',
            reason: 'only a method definition, abstract ones included, has the method kind, and an abstract one has no body the next check lets through, so the type test only narrows the member',
          },
        ],
      },
    },
    () => {
      it("a method's overload signature is no entry, since only its implementation has a body a call reaches", { meta: { steps: 3184 } }, () => {
        expect(entriesFor('export class A {\n  run(a: number): void\n  run(a: unknown) {}\n}')).toEqual([{ kind: 'method', name: 'run', key: 'L3C5' }])
      })
    },
  )

  it('named exports keep being read past a re-export, a class gives its methods, and a pattern or a const with no value gives nothing', { meta: { steps: 5350 } }, () => {
    expect(entriesFor("export { x } from './x.ts'\nexport class A { run() {} }\nexport const { a } = () => o\nexport let b\nexport function g() {}")).toEqual([
      { kind: 'method', name: 'run', key: 'L2C20' },
      { kind: 'export', name: 'g', key: 'L5C7' },
    ])
  })

  it("a router's computed key, a plain or private call, a builder with no handler, a handler that is no function and another method with a name make no entry", { meta: { steps: 13095 } }, () => {
    expect(
      entriesFor("const r = t.router({ [a]: p.query((o) => o), c: f((o) => o), d: p.query(), e: p.query(1), g: x.other('t', () => 1) })\nclass A { #query() {} m() { return { x: this.#query((o) => o), 1: p.query((o) => o) } } }"),
    ).toEqual([])
  })
})

describe('declaredFunctionsOf', () => {
  const namesIn = (source: string): string[][] => parsedOf(source, `entries-${parses++}.ts`).program.body.map((item) => declaredFunctionsOf(item).map(({ name }) => name))

  it('gives a declared function and each function a declaration names, and nothing for any other value, pattern or statement', { meta: { steps: 35 } }, () => {
    const source = 'function a() {} const b = () => 1; const c = 2; let d; const { e } = () => 1; const f = function () {}; class G {} x = () => 1'
    expect(namesIn(source)).toEqual([['a'], ['b'], [], [], [], ['f'], [], []])
  })
})

describe('computed keys', () => {
  it('a quoted key in brackets names no procedure', { meta: { steps: 3960 } }, () => {
    expect(entriesFor("export const r = router({ ['a']: p.query(() => 1), 'b': p.query(() => 2) })").map(({ name }) => name)).toEqual(['b'])
  })
})

describe('named handlers', () => {
  it('constants that name each other are followed no further than once around', { meta: { steps: 2394 } }, () => {
    expect(entriesFor('const a = b; const b = a; export default { fetch: a }').map(({ kind, key }) => `${kind} ${key}`)).toEqual(['fetch L1C50'])
  })

  it('a chain of constants is followed to its function', { meta: { steps: 3228 } }, () => {
    expect(entriesFor('const a = () => 1; const b = a; const c = b; export default { fetch: c }').map(({ key }) => key)).toEqual(['L1C10'])
  })
})
