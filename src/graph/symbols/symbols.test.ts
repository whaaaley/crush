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
            basis: '08149091ba937fbbcff18649cba83f11fae107eb2cc150f96ad729b15b4def26',
            reason: "an edge into a star's file lacking the name leads to no node, and every such edge is dropped at the end, so the check only spares making it",
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|8|[]',
            basis: '8039bc2e421abc3bafde6893d11b3bcd07bb63f40d24b1cbcbfd4373f22a6134',
            reason: 'a passed-on export is never asked about and its bindings name no binding of its own, so a stray entry finds no binding and changes nothing',
          },
          {
            id: "tell|src/graph/symbols/symbols.ts|symbolGraphOf|0|''",
            basis: 'bff72d8968ac0a6fd853dfeaea64d0cece2ecb40b29ff29bb3200c0c5e10b291',
            reason: 'a star no file answers finds no index by an empty path or by any other path no file has',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|2|[]',
            basis: '47a7674da17db3e90571af267e4bbfb18d4ca5257c38b384c2fcc6338f651243',
            reason: 'each low point is written when its file is entered, before anything reads it, so a stray first element is overwritten',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|3|[]',
            basis: 'ddf167bdcf4095c832be3cdc93c4bfc64d46ffd6b29976240381030517b28bfa',
            reason: 'each group is written when its group is finished, before anything reads it, so a stray first element is overwritten',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|4|[]',
            basis: 'c0bb8b7711c4a6e399de1fde618974ddc15ec1b9071f83837ee78f94d9569d09',
            reason: 'each open mark is written when its file is entered, before anything reads it, so a stray first element is overwritten',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|5|[]',
            basis: '29bd63e62009588b6e6354865ec02f57a1dd3eee6d715c3a27c1677a2d49f28a',
            reason: "groups are numbered by the list's own length, so a stray first entry moves every number and every lookup alike",
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|6|[]',
            basis: '3aab3a423191d16427f7dbf2c2391fd61db91edd55c05b6dabc4f040ef54bfdd',
            reason: 'each group is cut from its own root upward, so a stray entry at the bottom of the stack is never reached',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|1|0',
            basis: '15e231d5f553843dabb425daf3ba23d31559504949f46532fc0cb65177365bce',
            reason: 'the walk compares indices only with one another, so starting the count higher moves them all alike',
          },
          {
            id: 'tell|src/graph/symbols/symbols.ts|symbolGraphOf|3|1',
            basis: '46fbb4f6edb8c04cf592a86a5148a0db23a40fb0d86d9167b0642b92b362aa13',
            reason: 'the stack holds only the root when the walk starts, so its first and last entries are the same',
          },
          {
            id: "crush|src/graph/symbols/symbols.ts|symbolGraphOf|0|''",
            basis: '23088e7eac6d98d0a494361b822955a08ec65446265beefd688763af668856d2',
            reason: 'a star no file of the project answers finds no file by an empty path or by none',
          },
          {
            id: 'crush|src/graph/symbols/symbols.ts|symbolGraphOf|1|indexOf[root] !== undefined',
            basis: 'c5126e190484e6d0752e65e3aa7c5357be0f8fa6e91663af06c58cb524404402',
            reason: 'walking a root already finished again rebuilds its group from the same finished groups, with the same names',
          },
          {
            id: "tell|src/graph/symbols/symbols.ts|symbolGraphOf.keyOf|0|''",
            basis: '6d101b206e8beacf44ade921dc7a2fbd2ad40d4dd2e95e3bae0cd583b6c91d6f',
            reason: 'an import no file answers leads to a path no file has, empty or otherwise, which names no node, so the edge goes with the others leading nowhere',
          },
          {
            id: "crush|src/graph/symbols/symbols.ts|symbolGraphOf.keyOf|0|''",
            basis: '73ad85f6a2bceaa1e8896a173769ca6592cdfa78dc2b63883d56a63e0254d1c4',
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
