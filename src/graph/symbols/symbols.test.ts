import { describe, expect, it } from 'vite-plus/test'
import { parse } from '../../utils/ast.ts'
import { dataOf } from '../../utils/safe.testing.ts'
import { scanOf } from './file.testing.ts'
import { symbolGraphOf, reachedFrom } from './symbols.ts'
import { fileSymbolsOf, fileTreeOf } from './file.ts'
import { decodeReachKey } from './keys.ts'

// A key as its kind, path and name or offset, as `export:b.ts:x`.
const shortOf = (key: string): string => (decodeReachKey(key) ?? []).join(':')

type Joined = { nodes: string[]; edges: string[] }

// The joined graph of some files, each import resolved by its path among them, with every file and export node and every edge.
const joinedOf = (files: Record<string, string>, roots: Record<string, 'entry' | 'test'> = {}): Joined => {
  const parts = Object.entries(files).map(([path, source]) => {
    const { data: parsed } = parse(source, path)
    if (!parsed) return fileSymbolsOf(path, source, null)
    return fileSymbolsOf(path, source, fileTreeOf(path, scanOf(parsed)))
  })
  const resolve = (_from: string, specifier: string): string | null => {
    const path = specifier.replace(/^\.\//, '')
    return path in files ? path : null
  }
  const { nodes, edges } = symbolGraphOf({ files: parts, roots: new Map(Object.entries(roots)), resolve })
  const shown = [...nodes.values()].flatMap((node) => {
    if (node.kind === 'file') return [`${shortOf(node.key)}${node.parsed ? '' : ' unparsed'}`]
    if (node.kind === 'namespace') return [shortOf(node.key)]
    return node.kind === 'export' ? [`${shortOf(node.key)}${node.isOwn ? '' : ' passed'}`] : []
  })
  return { nodes: shown, edges: [...edges].flatMap(([from, out]) => [...out].map((to) => `${shortOf(from)} > ${shortOf(to)}`)) }
}

describe('All Dependency Graph Tests', () => {
  describe(
    'symbolGraphOf',
    {
      meta: {
        justifies: [
          {
            id: 'crush|src/graph/symbols/symbols.ts|symbolGraphOf|0|itemAt(namesAt, star).has(name)',
            basis: 'bd708aa21b01f662f104601ecd7f94c3d81629ccc5d14760c2a771c77d3122e3',
            reason: "an edge into a star's file lacking the name leads to no node, and every such edge is dropped at the end, so the check only spares making it",
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|8|[]',
            basis: '8895a4ed3be60b8b5e8b5b90bc2920b3c021e71011e2ef6e5bbe6eed55e11c2e',
            reason: 'a passed-on export is never asked about and its bindings name no binding of its own, so a stray entry finds no binding and changes nothing',
          },
          {
            id: "tell|src/graph/symbols/symbols.ts|symbolGraphOf|0|''",
            basis: '061b21c02ed9efdfb80d1a319b22f44139bb64243940c40df9cf8e4d7d501b28',
            reason: 'a star no file answers finds no index by an empty path or by any other path no file has',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|2|[]',
            basis: 'dbd338930f08acfb363204e5271c04adfa9298bc67841b18cb03a2ea35d598bd',
            reason: 'each low point is written when its file is entered, before anything reads it, so a stray first element is overwritten',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|3|[]',
            basis: '94fd6fe9459587c8f64bc602aa8b43f3fd6478833060453f9d674ce83f38bb0c',
            reason: 'each group is written when its group is finished, before anything reads it, so a stray first element is overwritten',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|4|[]',
            basis: 'b2cce536a7ab6b543bb905cb895593819df19e572af39637dab618b63bf2bd2c',
            reason: 'each open mark is written when its file is entered, before anything reads it, so a stray first element is overwritten',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|5|[]',
            basis: 'e38a5219aaf70b8c57bdb39217cac1fdd24d749fff23bfacb782ee23f9f53f1e',
            reason: "groups are numbered by the list's own length, so a stray first entry moves every number and every lookup alike",
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|6|[]',
            basis: '63f099483c7f233e7f29ee8c3daa05cf603189c59c7a064a668f27c7e682f705',
            reason: 'each group is cut from its own root upward, so a stray entry at the bottom of the stack is never reached',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|1|0',
            basis: '2bb07c4d9449918dc98f2d5998ba43ebe632a73cfc4fea8672de47585e165aa3',
            reason: 'the walk compares indices only with one another, so starting the count higher moves them all alike',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|3|1',
            basis: 'fc8b53a0652bf5dd611bc939f79b7e40ea1eead20846bc68f2cad7bc5d711d8d',
            reason: 'the stack holds only the root when the walk starts, so its first and last entries are the same',
          },
          {
            id: "crush|src/graph/symbols/symbols.ts|symbolGraphOf|0|''",
            basis: '29330803694aa4457ecd3aaf409036b4736d03ece070307171ed797a62194f5a',
            reason: 'a star no file of the project answers finds no file by an empty path or by none',
          },
          {
            id: 'crush|src/graph/symbols/symbols.ts|symbolGraphOf|1|indexOf[root] !== undefined',
            basis: 'ca464acbcc7b4bfd6a025c7ef57cef8336aafa804e8d3a0bee7838e8733d163d',
            reason: 'walking a root already finished again rebuilds its group from the same finished groups, with the same names',
          },
          {
            id: "tell|src/graph/symbols/symbols.ts|symbolGraphOf.keyOf|0|''",
            basis: 'fbe1ffeb345276a9caef06ad13fc74b3b545e2d68bd618a72948c663bfa476e5',
            reason: 'an import no file answers leads to a path no file has, empty or otherwise, which names no node, so the edge goes with the others leading nowhere',
          },
          {
            id: "crush|src/graph/symbols/symbols.ts|symbolGraphOf.keyOf|0|''",
            basis: '546ade63781ecdb42e1d68db5cc7f159e978b6995beda183b0ae7abc165b79c8',
            reason: 'an import no file answers leads to an empty path or to no path, and neither names a node, so the edge goes with the others leading nowhere',
          },
        ],
      },
    },
    () => {
      it('resolves imports to the files and exports they name, drops what names nothing, and reaches every export of an entry', { meta: { steps: 3747 } }, () => {
        const files = {
          'a.ts': 'import { x } from "./b.ts"\nimport * as all from "./b.ts"\nexport const y = x + all.z\nimport { gone } from "./missing.ts"\nimport { nope } from "./b.ts"',
          'b.ts': 'export const x = 1\nexport const z = 2',
        }
        expect(joinedOf(files, { 'a.ts': 'entry' })).toEqual({
          nodes: ['file:a.ts', 'export:a.ts:y', 'namespace:a.ts', 'file:b.ts', 'export:b.ts:x', 'export:b.ts:z', 'namespace:b.ts'],
          edges: [
            'file:a.ts > export:b.ts:x',
            'file:a.ts > export:b.ts:z',
            'file:a.ts > file:b.ts',
            'file:a.ts > namespace:a.ts',
            'binding:a.ts:70 > export:b.ts:x',
            'binding:a.ts:70 > export:b.ts:z',
            'export:a.ts:y > binding:a.ts:70',
            'export:b.ts:x > binding:b.ts:13',
            'export:b.ts:z > binding:b.ts:32',
            'namespace:a.ts > export:a.ts:y',
            'namespace:b.ts > export:b.ts:x',
            'namespace:b.ts > export:b.ts:z',
          ],
        })
      })

      it('passes every export but the default on through a star, along chains of stars and around a loop of them', { meta: { steps: 3919 } }, () => {
        const files = {
          'barrel.ts': 'export * from "./one.ts"\nexport * from "./two.ts"\nexport const own = 1',
          'one.ts': 'export const a = 1\nexport default 2',
          'two.ts': 'export * from "./one.ts"\nexport const b = 3',
          'loop.ts': 'export * from "./loop2.ts"',
          'loop2.ts': 'export * from "./loop.ts"\nexport const c = 4',
        }
        const { nodes, edges } = joinedOf(files)
        expect([nodes.filter((node) => node.endsWith('passed') && !node.startsWith('namespace')), edges.filter((edge) => edge.startsWith('export') || edge.startsWith('namespace'))]).toEqual([
          ['export:barrel.ts:a passed', 'export:barrel.ts:b passed', 'export:two.ts:a passed', 'export:loop.ts:c passed'],
          [
            'export:barrel.ts:own > binding:barrel.ts:63',
            'export:one.ts:a > binding:one.ts:13',
            'export:two.ts:b > binding:two.ts:38',
            'export:loop2.ts:c > binding:loop2.ts:39',
            'namespace:barrel.ts > export:barrel.ts:own',
            'namespace:barrel.ts > export:barrel.ts:a',
            'namespace:barrel.ts > export:barrel.ts:b',
            'export:barrel.ts:a > export:one.ts:a',
            'export:barrel.ts:a > export:two.ts:a',
            'export:barrel.ts:b > export:two.ts:b',
            'namespace:one.ts > export:one.ts:a',
            'namespace:one.ts > export:one.ts:default',
            'namespace:two.ts > export:two.ts:b',
            'namespace:two.ts > export:two.ts:a',
            'export:two.ts:a > export:one.ts:a',
            'namespace:loop.ts > export:loop.ts:c',
            'export:loop.ts:c > export:loop2.ts:c',
            'namespace:loop2.ts > export:loop2.ts:c',
          ],
        ])
      })

      it('loads each file a glob matches from its folder or from the root, leaving out a negated one, and keeps an unparsed entry', { meta: { steps: 2500 } }, () => {
        const files = { 'main.ts': 'const all = import.meta.glob(["./pages/*.ts", "!./pages/skip.ts"])\nconst root = import.meta.glob("/top.ts")', 'pages/a.ts': '', 'pages/skip.ts': '', 'top.ts': '', 'bad.ts': 'export const =' }
        const { nodes, edges } = joinedOf(files, { 'bad.ts': 'entry' })
        expect([nodes.filter((node) => node.startsWith('file')), edges]).toEqual([
          ['file:main.ts', 'file:pages/a.ts', 'file:pages/skip.ts', 'file:top.ts', 'file:bad.ts unparsed'],
          ['file:main.ts > file:pages/a.ts', 'file:main.ts > namespace:pages/a.ts', 'file:main.ts > file:top.ts', 'file:main.ts > namespace:top.ts', 'file:bad.ts > namespace:bad.ts'],
        ])
      })

      it("reads a glob from its file's own folder, a leading slash from the root, and one climbing out of the project as matching nothing", { meta: { steps: 3259 } }, () => {
        const files = {
          'src/app/main.ts': 'const near = import.meta.glob("./pages/*.ts")\nconst top = import.meta.glob("/top.ts")\nconst out = import.meta.glob("../../../out/*.ts")',
          'src/app/pages/a.ts': '',
          'src/app/pages/b.ts': '',
          'src/top.ts': '',
          'top.ts': '',
        }
        expect(joinedOf(files).edges).toEqual([
          'file:src/app/main.ts > file:src/app/pages/a.ts',
          'file:src/app/main.ts > namespace:src/app/pages/a.ts',
          'file:src/app/main.ts > file:src/app/pages/b.ts',
          'file:src/app/main.ts > namespace:src/app/pages/b.ts',
          'file:src/app/main.ts > file:top.ts',
          'file:src/app/main.ts > namespace:top.ts',
        ])
      })

      it('passes a name on through every file of a loop of stars, however the loop is entered', { meta: { steps: 1473 } }, () => {
        const files = { 'a.ts': 'export * from "./b.ts"\nexport * from "./h.ts"', 'b.ts': 'export * from "./a.ts"', 'h.ts': 'export const x = 1' }
        const { nodes } = joinedOf(files)
        expect(nodes.filter((node) => node.endsWith('passed'))).toEqual(['export:a.ts:x passed', 'export:b.ts:x passed'])
      })

      it('passes a name on through every file of a loop of four stars, which share one group', { meta: { steps: 3030 } }, () => {
        const files = {
          'a.ts': 'export * from "./b.ts"',
          'b.ts': 'export * from "./c.ts"\nexport * from "./f.ts"',
          'c.ts': 'export * from "./d.ts"',
          'd.ts': 'export * from "./a.ts"\nexport * from "./e.ts"',
          'e.ts': 'export const x = 1',
          'f.ts': 'export const y = 2',
        }
        const passed = ['a', 'b', 'c', 'd'].flatMap((file) => [`export:${file}.ts:y passed`, `export:${file}.ts:x passed`])
        expect(joinedOf(files).nodes.filter((node) => node.endsWith('passed'))).toEqual(passed)
      })

      it('passes on the names of a file a star reaches after one it reached twice', { meta: { steps: 2346 } }, () => {
        const files = { 'a.ts': 'export * from "./b.ts"\nexport * from "./c.ts"', 'b.ts': 'export * from "./d.ts"\nexport * from "./c.ts"', 'c.ts': 'export const x = 1', 'd.ts': 'export const z = 1' }
        expect(joinedOf(files).nodes.filter((node) => node.endsWith('passed'))).toEqual(['export:a.ts:z passed', 'export:a.ts:x passed', 'export:b.ts:z passed', 'export:b.ts:x passed'])
      })

      it('passes on the names of one star beside a star of a module outside the project', { meta: { steps: 1130 } }, () => {
        const { nodes, edges } = joinedOf({ 'a.ts': 'export * from "pkg"\nexport * from "./b.ts"', 'b.ts': 'export const x = 1' })
        expect([nodes.filter((node) => node.endsWith('passed')), edges.filter((edge) => edge.startsWith('export:a'))]).toEqual([['export:a.ts:x passed'], ['export:a.ts:x > export:b.ts:x']])
      })

      it('passes nothing on from a star of a module outside the project, and matches nothing with a negated glob climbing out of it', { meta: { steps: 2056 } }, () => {
        const files = { 'a.ts': 'export * from "pkg"\nexport const own = 1\nconst g = import.meta.glob(["./b.ts", "!../../b.ts"])', 'b.ts': '' }
        const { nodes, edges } = joinedOf(files)
        const exports = nodes.filter((node) => node.startsWith('export'))
        expect([exports, edges.filter((edge) => edge.includes('b.ts'))]).toEqual([['export:a.ts:own'], ['file:a.ts > file:b.ts', 'file:a.ts > namespace:b.ts']])
      })

      it('drops an edge to a name its module does not export wherever it sits among the edges of its node', { meta: { steps: 2162 } }, () => {
        const { edges } = joinedOf({ 'a.ts': 'import { x, nope } from "./b.ts"\nexport const y = [x, nope]', 'b.ts': 'export const x = 1' })
        expect(edges.filter((edge) => edge.startsWith('binding'))).toEqual(['binding:a.ts:46 > export:b.ts:x'])
      })

      it('places a namespace and an export a star passes on at the first line, since neither is written anywhere', { meta: { steps: 921 } }, () => {
        const parts = ['a.ts', 'b.ts'].map((path) => {
          const source = path === 'a.ts' ? '\n\nexport * from "./b.ts"' : '\n\nexport const x = 1'
          return fileSymbolsOf(path, source, fileTreeOf(path, scanOf(dataOf(parse(source, path)))))
        })
        const { nodes } = symbolGraphOf({ files: parts, roots: new Map(), resolve: (_from, specifier) => specifier.slice(2) })
        const named = [...nodes.values()].filter((node) => node.kind === 'export' || node.kind === 'namespace')
        expect(named.map((node) => `${shortOf(node.key)} ${node.line}`)).toEqual(['namespace:a.ts 1', 'export:b.ts:x 3', 'namespace:b.ts 1', 'export:a.ts:x 1'])
      })
    },
  )

  describe('reachedFrom', () => {
    it('reaches every node the edges lead to from the starts, the starts included, each once around a loop', { meta: { steps: 27 } }, () => {
      const edges = new Map([
        ['a', ['b', 'c']],
        ['b', ['a', 'd']],
      ])
      expect([...reachedFrom(edges, ['a'])].toSorted()).toEqual(['a', 'b', 'c', 'd'])
    })

    it('never enters a node it may not, nor what lies only past it', { meta: { steps: 15 } }, () => {
      const edges = new Map([
        ['a', ['b', 'c']],
        ['b', ['d']],
      ])
      expect([...reachedFrom(edges, ['a'], (key) => key !== 'b')].toSorted()).toEqual(['a', 'c'])
    })
  })
})
