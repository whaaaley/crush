import { describe, expect, it } from 'vite-plus/test'
import { bindingsOf } from '../graph/cfg/cfg.ts'
import { pathsOf } from '../graph/cfg/paths.ts'
import { walk } from '../utils/ast.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { mutationsOf } from './mutator.ts'
import { errorNamePattern, stringLiteral } from './string-literal.mutator.ts'
import { dataOf } from '../utils/safe.testing.ts'
import { kindsOf, mutantsOf, spansOf } from './mutators.testing.ts'

const swapsOf = (source: string): string[] => {
  const found: string[] = []
  const parsed = parsedOf(source, 'a.ts')
  const bindings = bindingsOf(dataOf(pathsOf(parsed)))
  walk(parsed.program, (visit) => {
    for (const { start, end, replacement } of mutationsOf(stringLiteral, { ...visit, source, comments: parsed.comments, path: 'a.ts', project: new Map(), bindings })) found.push(source.slice(start, end) + ' > ' + replacement)
  })
  return found
}

describe('stringLiteral', () => {
  it('leaves a string inside an error it builds, whose text only a person reads', { meta: { steps: 2967 } }, () => {
    expect(swapsOf("const f = (a: number) => {\n  if (a) throw new Error('no a')\n  return 'kept'\n}\n")).toEqual(['\'kept\' > ""'])
  })

  it('leaves a template inside an error it builds', { meta: { steps: 2698 } }, () => {
    expect(swapsOf('const f = (a: number) => {\n  throw new RangeError(`bad ${a}`)\n}\n')).toEqual([])
  })

  it('leaves a string passed to a function that reads that parameter only to build an error', { meta: { steps: 7652 } }, () => {
    expect(swapsOf("const need = <T>(value: T | null, what: string): T => {\n  if (value === null) throw new Error(`no ${what}`)\n  return value\n}\nconst f = (a: number | null) => need(a, 'a')\n")).toEqual([])
  })

  it('mutates a string passed to a function that also reads that parameter outside an error', { meta: { steps: 5464 } }, () => {
    expect(swapsOf("const label = (what: string): string => {\n  if (!what) throw new Error(`no ${what}`)\n  return what\n}\nconst f = () => label('a')\n")).toEqual(['\'a\' > ""'])
  })
})

describe('stringLiteral diagnostics', () => {
  it('leaves a template thrown bare, with no error class around it', { meta: { steps: 2294 } }, () => {
    expect(swapsOf('const f = (a: number) => {\n  throw `bad ${a}`\n}\n')).toEqual([])
  })

  it('leaves a string an error class is called with, without new', { meta: { steps: 1355 } }, () => {
    expect(swapsOf("const f = () => Error('no')\n")).toEqual([])
  })

  it('mutates a string a member names as an error class is built with, since the name is not plain', { meta: { steps: 1683 } }, () => {
    expect(swapsOf("const f = () => new errors.Error('no')\n")).toEqual(['\'no\' > ""'])
  })

  it('leaves a string passed to a declared function reading that parameter only to build an error', { meta: { steps: 5280 } }, () => {
    expect(swapsOf("function need(value: unknown, what: string) {\n  if (!value) throw new Error(what)\n  return value\n}\nconst f = (a: unknown) => need(a, 'a')\n")).toEqual([])
  })

  it('leaves a string passed to a function expression reading that parameter only to build an error', { meta: { steps: 5594 } }, () => {
    expect(swapsOf("const need = function (value: unknown, what: string) {\n  if (!value) throw new Error(what)\n  return value\n}\nconst f = (a: unknown) => need(a, 'a')\n")).toEqual([])
  })

  it('mutates a string passed to a destructured parameter, whose reads it does not follow', { meta: { steps: 4850 } }, () => {
    expect(swapsOf("const need = ({ what }: { what: string }) => {\n  throw new Error(what)\n}\nconst f = () => need({ what: 'a' })\n")).toEqual(['\'a\' > ""'])
  })

  it('mutates a string passed to a parameter the function never reads', { meta: { steps: 3649 } }, () => {
    expect(swapsOf("const need = (value: unknown, what: string) => value\nconst f = (a: unknown) => need(a, 'a')\n")).toEqual(['\'a\' > ""'])
  })

  it('mutates a string passed to a function the file does not name', { meta: { steps: 1965 } }, () => {
    expect(swapsOf("const f = (a: unknown) => need(a, 'a')\n")).toEqual(['\'a\' > ""'])
  })

  it('mutates a string passed to a method, whose function it does not follow', { meta: { steps: 2163 } }, () => {
    expect(swapsOf("const f = (o: O) => o.need('a')\n")).toEqual(['\'a\' > ""'])
  })
  it('mutates a string passed past the last parameter, which no parameter reads', { meta: { steps: 3730 } }, () => {
    expect(swapsOf("const need = (what: string) => {\n  throw new Error(what)\n}\nconst f = () => need('a', 'b')\n")).toEqual(['\'b\' > ""'])
  })

  it('mutates a string handed to new on a named function, which is no call of it', { meta: { steps: 3436 } }, () => {
    expect(swapsOf("const Need = function (what: string) {\n  throw new Error(what)\n}\nconst f = () => new Need('a')\n")).toEqual(['\'a\' > ""'])
  })

  it('names no function a declaration exports by default without a name', { meta: { steps: 2321 } }, () => {
    expect(swapsOf("export default function () {\n  return 'a'\n}\nconst f = () => g('b')\n")).toEqual(['\'a\' > ""', '\'b\' > ""'])
  })

  it('mutates a string passed to a function declared with no body, which reads nothing', { meta: { steps: 2436 } }, () => {
    expect(swapsOf("declare function need(what: string): never\nconst f = () => need('a')\n")).toEqual(['\'a\' > ""'])
  })

  it('leaves a string an error class is built with by new outside a throw', { meta: { steps: 1187 } }, () => {
    expect(swapsOf("const e = new Error('no')\n")).toEqual([])
  })

  it('mutates a string passed to a name bound to no function', { meta: { steps: 2235 } }, () => {
    expect(swapsOf("const need = g()\nconst f = () => need('a')\n")).toEqual(['\'a\' > ""'])
  })

  it('mutates a string passed to a name declared with no value', { meta: { steps: 1863 } }, () => {
    expect(swapsOf("let need\nconst f = () => need('a')\n")).toEqual(['\'a\' > ""'])
  })

  it('leaves a string passed to a parameter read only in an error, though a private name shares its name', { meta: { steps: 5914 } }, () => {
    expect(swapsOf("class C {\n  #what = 0\n  m() {\n    const need = (what: string) => {\n      if (this.#what) return 0\n      throw new Error(what)\n    }\n    return need('a')\n  }\n}\n")).toEqual([])
  })

  it('mutates a string called as a function, which is no argument', { meta: { steps: 1170 } }, () => {
    expect(swapsOf("const f = () => 'a'()\n")).toEqual(['\'a\' > ""'])
  })

  it('mutates a string passed to a parameter sharing the name of the function taking it', { meta: { steps: 4620 } }, () => {
    expect(swapsOf("function need(need: (x: number, what: string) => void, what: string) {\n  if (!need) throw new Error(what)\n  need(1, 'a')\n}\n")).toEqual(['\'a\' > ""'])
  })

  it('names no function a destructuring declares', { meta: { steps: 3889 } }, () => {
    expect(swapsOf("const { need } = function (what: string) {\n  throw new Error(what)\n}\nconst f = () => need('a')\n")).toEqual(['\'a\' > ""'])
  })
})

describe('stringLiteral imports', () => {
  const lookup = 'export const entryAt = (map: Map<string, number>, key: string, name: string): number => {\n  const value = map.get(key)\n  if (value === undefined) throw new Error(`no entry for ${name}`)\n  return value\n}\n'
  const call = "const f = (m: Map<string, number>) => entryAt(m, 'k', 'a kept key')\n"
  const kept = ['\'k\' > ""']
  const mutated = ['\'k\' > ""', '\'a kept key\' > ""']

  const mutantsIn = (files: Record<string, string>, path = 'src/a/a.ts'): string[] => {
    const parsed = new Map(Object.entries(files).map(([file, source]) => [file, parsedOf(source, file).program]))
    const source = files[path] ?? ''
    const found: string[] = []
    const own = parsedOf(source, path)
    const bindings = bindingsOf(dataOf(pathsOf(own)))
    walk(own.program, (visit) => {
      for (const { start, end, replacement } of mutationsOf(stringLiteral, { ...visit, source, comments: own.comments, path, project: parsed, bindings })) found.push(source.slice(start, end) + ' > ' + replacement)
    })
    return found
  }

  describe(
    'resolvedOf',
    {
      meta: {
        justifies: [
          {
            id: 'behavior|src/mutators/string-literal.mutator.ts|resolvedOf|0|null',
            basis: '38d1db85af1c93ada23b017c642ed7f7d4eff03ee39332fcddb8a5995b30893e',
            reason: 'no change: its caller looks any other result up as a project path, and `true` names no file, so a bare specifier follows nothing either way',
          },
          {
            id: 'behavior|src/mutators/string-literal.mutator.ts|resolvedOf|1|null',
            basis: '134d248aab28994decf5e0f45fd05911a9d4d760be01fb111de53ee091dbd6ee',
            reason: 'no change: its caller looks any other result up as a project path, and `true` names no file, so a specifier past the root follows nothing either way',
          },
        ],
      },
    },
    () => {
      it('follows no bare specifier, though a project file has its name', { meta: { steps: 3445 } }, () => {
        expect(mutantsIn({ 'lookup.ts': lookup, 'src/a/a.ts': `import { entryAt } from 'lookup.ts'\n${call}` })).toEqual(mutated)
      })

      it('follows no specifier climbing past the root', { meta: { steps: 3469 } }, () => {
        expect(mutantsIn({ 'lookup.ts': lookup, 'src/a/a.ts': `import { entryAt } from '../../../lookup.ts'\n${call}` })).toEqual(mutated)
      })
    },
  )

  it('leaves a string passed to an imported function reading that parameter only to build an error', { meta: { steps: 4415 } }, () => {
    expect(mutantsIn({ 'src/utils/lookup.ts': lookup, 'src/a/a.ts': `import { entryAt } from '../utils/lookup.ts'\n${call}` })).toEqual(kept)
  })

  it('follows an import through a module passing the function on', { meta: { steps: 4463 } }, () => {
    expect(mutantsIn({ 'src/utils/lookup.ts': lookup, 'src/utils/ast.ts': "export { entryAt } from './lookup.ts'\n", 'src/a/a.ts': `import { entryAt } from '../utils/ast.ts'\n${call}` })).toEqual(kept)
  })

  it('follows an import under another local name', { meta: { steps: 4405 } }, () => {
    expect(mutantsIn({ 'src/a/lookup.ts': lookup, 'src/a/a.ts': "import { entryAt as at } from './lookup.ts'\nconst f = (m: Map<string, number>) => at(m, 'k', 'a kept key')\n" })).toEqual(kept)
  })

  it('follows an import naming its export by a string', { meta: { steps: 4383 } }, () => {
    expect(mutantsIn({ 'src/a/lookup.ts': lookup, 'src/a/a.ts': "import { 'entryAt' as at } from './lookup.ts'\nconst f = (m: Map<string, number>) => at(m, 'k', 'a kept key')\n" })).toEqual(kept)
  })

  it('follows a re-export under another name', { meta: { steps: 4453 } }, () => {
    expect(
      mutantsIn({ 'src/a/lookup.ts': lookup, 'src/a/relay.ts': "export { entryAt as need } from './lookup.ts'\n", 'src/a/a.ts': "import { need } from './relay.ts'\nconst f = (m: Map<string, number>) => need(m, 'k', 'a kept key')\n" }),
    ).toEqual(kept)
  })

  it('follows an export of a local function under another name', { meta: { steps: 4425 } }, () => {
    expect(mutantsIn({ 'src/a/lookup.ts': `${lookup.replace('export const entryAt', 'const x')}export { x as entryAt }\n`, 'src/a/a.ts': `import { entryAt } from './lookup.ts'\n${call}` })).toEqual(kept)
  })

  it('follows the one name of an import listing several', { meta: { steps: 4891 } }, () => {
    expect(mutantsIn({ 'src/a/lookup.ts': `export const g = () => 0\n${lookup}`, 'src/a/a.ts': `import { g, entryAt } from './lookup.ts'\n${call}` })).toEqual(kept)
  })

  it('follows the one name of a re-export listing several', { meta: { steps: 4481 } }, () => {
    expect(mutantsIn({ 'src/a/lookup.ts': `export const g = () => 0\n${lookup}`, 'src/a/relay.ts': "export { g, entryAt } from './lookup.ts'\n", 'src/a/a.ts': `import { entryAt } from './relay.ts'\n${call}` })).toEqual(kept)
  })

  it('follows a second export of an exported function under another name', { meta: { steps: 4449 } }, () => {
    expect(mutantsIn({ 'src/a/lookup.ts': `${lookup}export { entryAt as need }\n`, 'src/a/a.ts': "import { need } from './lookup.ts'\nconst f = (m: Map<string, number>) => need(m, 'k', 'a kept key')\n" })).toEqual(kept)
  })

  it('binds an import to the declared function of its name, not one declared before it', { meta: { steps: 3938 } }, () => {
    const declared = 'export function other(m: unknown, k: string, name: string) {\n  throw new Error(name)\n}\nexport function entryAt(m: unknown, k: string, name: string) {\n  if (!name) throw new Error(name)\n  return name\n}\n'
    expect(mutantsIn({ 'src/a/lookup.ts': declared, 'src/a/a.ts': `import { entryAt } from './lookup.ts'\n${call}` })).toEqual(mutated)
  })

  it('binds no default or namespace import to a named export', { meta: { steps: 6553 } }, () => {
    expect([mutantsIn({ 'src/a/lookup.ts': lookup, 'src/a/a.ts': `import entryAt from './lookup.ts'\n${call}` }), mutantsIn({ 'src/a/lookup.ts': lookup, 'src/a/a.ts': `import * as entryAt from './lookup.ts'\n${call}` })]).toEqual([
      mutated,
      mutated,
    ])
  })

  it('follows the import at a call outside a nested function sharing its name', { meta: { steps: 7687 } }, () => {
    const shadowed = "import { entryAt } from './lookup.ts'\nconst g = () => {\n  const entryAt = (m: unknown, k: string, name: string) => name\n  return entryAt\n}\nconst f = (m: Map<string, number>) => entryAt(m, 'k', 'a kept key')\n"
    expect(mutantsIn({ 'src/a/lookup.ts': lookup, 'src/a/a.ts': shadowed })).toEqual(kept)
  })

  it('follows the import declaration that names the callee among several', { meta: { steps: 5218 } }, () => {
    expect(mutantsIn({ 'src/a/other.ts': 'export const g = () => 0\n', 'src/a/lookup.ts': lookup, 'src/a/a.ts': `import { g } from './other.ts'\nimport { entryAt } from './lookup.ts'\n${call}` })).toEqual(kept)
  })

  it('binds no default import a relay passes on to a named export', { meta: { steps: 3529 } }, () => {
    expect(mutantsIn({ 'src/a/lookup.ts': lookup, 'src/a/relay.ts': "import entryAt from './lookup.ts'\nexport { entryAt }\n", 'src/a/a.ts': `import { entryAt } from './relay.ts'\n${call}` })).toEqual(mutated)
  })

  it('follows a function declared second in one declaration', { meta: { steps: 4417 } }, () => {
    const declared = lookup.replace('export const entryAt', 'export const g = () => 0, entryAt')
    expect(mutantsIn({ 'src/a/lookup.ts': declared, 'src/a/a.ts': `import { entryAt } from './lookup.ts'\n${call}` })).toEqual(kept)
  })

  it('binds an import to no function the target file only nests', { meta: { steps: 3495 } }, () => {
    const nested = `export const g = () => {\n  ${lookup.replace('export ', '')}  return entryAt\n}\n`
    expect(mutantsIn({ 'src/a/lookup.ts': nested, 'src/a/a.ts': `import { entryAt } from './lookup.ts'\n${call}` })).toEqual(mutated)
  })

  it('ends a re-export cycle, following nothing', { meta: { steps: 3563 } }, () => {
    expect(mutantsIn({ 'src/a/b.ts': "export { entryAt } from './c.ts'\n", 'src/a/c.ts': "export { entryAt } from './b.ts'\n", 'src/a/a.ts': `import { entryAt } from './b.ts'\n${call}` })).toEqual(mutated)
  })

  it('follows no bare specifier, even one naming a project file', { meta: { steps: 3445 } }, () => {
    expect(mutantsIn({ 'src/a/lookup.ts': lookup, 'src/a/a.ts': `import { entryAt } from 'lookup.ts'\n${call}` })).toEqual(mutated)
  })

  it('follows no specifier climbing past the project root', { meta: { steps: 3453 } }, () => {
    expect(mutantsIn({ 'lookup.ts': lookup, 'a.ts': `import { entryAt } from '../lookup.ts'\n${call}` }, 'a.ts')).toEqual(mutated)
  })

  it('follows no import into a file the project no longer holds', { meta: { steps: 7870 } }, () => {
    const files = { 'src/a/lookup.ts': lookup, 'src/a/a.ts': `import { entryAt } from './lookup.ts'\n${call}` }
    expect([mutantsIn(files), mutantsIn({ 'src/a/a.ts': files['src/a/a.ts'] })]).toEqual([kept, mutated])
  })
})

describe('errorNamePattern', () => {
  it('matches the name of an error class and no other name', { meta: { steps: 0 } }, () => {
    expect(['Error', 'RangeError', 'ErrorBoundary', 'error'].map((name) => errorNamePattern.test(name))).toEqual([true, true, false, false])
  })
})

describe('kinds', () => {
  it('a replaced expression is switched beside its original', { meta: { steps: 805 } }, () => {
    expect(kindsOf('StringLiteral', "x = 'a'")).toEqual(['expression'])
  })
})

describe('spans', () => {
  it('a literal off any optional chain keeps its own span', { meta: { steps: 1265 } }, () => {
    expect(spansOf('StringLiteral', "x = 'ab'.trim()")).toEqual([[4, 8]])
  })

  it('an argument inside an optional chain is off its spine and keeps its own span', { meta: { steps: 1683 } }, () => {
    expect(spansOf('StringLiteral', "x = o?.m('ab')")).toEqual([[9, 13]])
  })
})

describe('mutants', () => {
  it('a string empties', { meta: { steps: 805 } }, () => {
    expect(mutantsOf('StringLiteral', "x = 'a'")).toEqual(['x = ""'])
  })

  it('an empty string gains text', { meta: { steps: 805 } }, () => {
    expect(mutantsOf('StringLiteral', "x = ''")).toEqual(['x = "Stryker was here!"'])
  })

  it("a dynamic import's path stays, as Stryker leaves it", { meta: { steps: 1147 } }, () => {
    expect(mutantsOf('StringLiteral', "f = () => import('./x.ts')")).toEqual([])
  })

  it('a module name stays', { meta: { steps: 788 } }, () => {
    expect(mutantsOf('StringLiteral', "import a from 'a'")).toEqual([])
  })

  it('a string key stays', { meta: { steps: 1247 } }, () => {
    expect(mutantsOf('StringLiteral', "x = { 'k': 1 }")).toEqual([])
  })

  it('a required name stays', { meta: { steps: 1142 } }, () => {
    expect(mutantsOf('StringLiteral', "x = require('a')")).toEqual([])
  })

  it("a string compared strictly in a fork test is the fork pass's", { meta: { steps: 1483 } }, () => {
    expect(mutantsOf('StringLiteral', "if (s === 'a') f()")).toEqual([])
  })

  it('a string compared strictly outside a test empties', { meta: { steps: 1215 } }, () => {
    expect(mutantsOf('StringLiteral', "x = s === 'a'")).toEqual(['x = s === ""'])
  })

  it('a string compared loosely in a fork test empties', { meta: { steps: 1501 } }, () => {
    expect(mutantsOf('StringLiteral', "if (s == 'a') f()")).toEqual(['if (s == "") f()'])
  })

  it('a template empties', { meta: { steps: 1366 } }, () => {
    expect(mutantsOf('StringLiteral', 'x = `a${b}`')).toEqual(['x = ``'])
  })

  it('an empty template gains text', { meta: { steps: 985 } }, () => {
    expect(mutantsOf('StringLiteral', 'x = ``')).toEqual(['x = `Stryker was here!`'])
  })

  it('a tagged template stays', { meta: { steps: 1359 } }, () => {
    expect(mutantsOf('StringLiteral', 'x = tag`a`')).toEqual([])
  })
})
