import { describe, expect, it } from 'vite-plus/test'
import { parse } from '../../utils/ast.ts'
import { dataOf } from '../../utils/safe.testing.ts'
import { scanOf } from '../symbols/file.testing.ts'
import { decodeReachKey, functionKey } from '../symbols/keys.ts'
import { fileTreeOf } from '../symbols/file.ts'
import { runnersOf } from './tests.ts'

const runnersIn = (source: string): ReturnType<typeof runnersOf> => {
  const parsed = dataOf(parse(source, 'a.test.ts'))
  return runnersOf('a.test.ts', fileTreeOf('a.test.ts', scanOf(parsed)))
}

describe('All Unused Tests', () => {
  describe(
    'runnersOf',
    {
      meta: {
        justifies: [
          {
            id: 'crush|src/graph/unused/tests.ts|runnersOf.bodyOf|0|body',
            basis: 'b8c3d1b667bd04c47a08a40c47be923ffbfc8a55b2941cb4c62bbe120ef017da',
            reason: 'a name bound to nothing the file declares finds no binding whether it is looked up as itself or as no definition, so the fallback changes nothing',
          },
          {
            id: "crush|src/graph/unused/tests.ts|runnersOf.callOf|0|callee.type !== 'Identifier'",
            basis: '490b4ee25662eee8516e4baa880acaf6e7658a1e432db0df1329101eb11c7925',
            reason: 'only an identifier callee carries a name, so another callee fails the name lookup as it fails this check, which only narrows the type',
          },
          {
            id: "crush|src/graph/unused/tests.ts|runnersOf|0|node.callee.type === 'Identifier'",
            basis: 'ba6e217bc6bb1603cccd4edc324805a94d5669665c48dd3c3e8054408e410a56',
            reason: 'only an identifier callee carries a name, so another callee fails the name lookup as it fails this check, which only narrows the type',
          },
        ],
      },
    },
    () => {
      it('names a test by its groups and title, a hook by its groups and hook, and a group by its title', { meta: { steps: 2010 } }, () => {
        const source = "describe('g', () => { beforeEach(() => {}); it('t', () => {}) })"
        const { tests, hooks, inside } = runnersIn(source)
        const group = functionKey('a.test.ts', source.indexOf('() => { before'))
        const test = functionKey('a.test.ts', source.lastIndexOf('() => {}'))
        expect([tests, hooks.map(([label]) => label), inside.some(([outer, inner]) => outer === group && inner === test)]).toEqual([[['a.test.ts::g > t', test]], ['a.test.ts::g', 'a.test.ts::g > beforeEach'], true])
      })

      it('leaves unnamed a test whose title is formatted per row or computed', { meta: { steps: 1844 } }, () => {
        const { tests } = runnersIn("it.each([1])('t %i', () => {}); it(title, () => {})")
        expect(tests.map(([label]) => label)).toEqual(['', ''])
      })

      it('reads a test body a name binds through its binding', { meta: { steps: 1077 } }, () => {
        const source = "const body = () => {}; it('t', body)"
        const { tests } = runnersIn(source)
        expect(tests.map(([, fn]) => fn)).toEqual([JSON.stringify(['binding', 'a.test.ts', source.indexOf('body =')])])
      })

      it('takes no computed member, `this`, other object or bodiless call for a test, hook or group, nor a hook whose body is an imported name', { meta: { steps: 4254 } }, () => {
        const source = "import { setup } from './s.ts'\nit['skip']('a', () => {}); this.it('b', () => {}); obj.it('c', () => {})\nbeforeEach(setup); obj.beforeEach(() => {}); describe('only title')"
        expect(runnersIn(source)).toEqual({ tests: [], hooks: [], inside: [] })
      })

      it('leaves unnamed every test and hook inside a group whose title is computed', { meta: { steps: 2040 } }, () => {
        const { tests, hooks } = runnersIn("describe(name, () => { beforeEach(() => {}); it('t', () => {}) })")
        expect([...tests, ...hooks].map(([label]) => label)).toEqual(['', '', ''])
      })

      it('places a test inside every group around it at any depth, and never inside another test', { meta: { steps: 4274 } }, () => {
        const short = ([outer, inner]: [string, string]): string => `${String(decodeReachKey(outer)?.[2])} ${String(decodeReachKey(inner)?.[2])}`
        const nested = runnersIn("describe('g', () => { it('a', () => {}); describe('h', () => { it('b', () => {}) }) })")
        const inTest = runnersIn("it('outer', () => { it('inner', () => {}) })")
        expect([nested.inside.map(short), inTest.inside]).toEqual([['14 30', '55 71', '14 71', '14 55'], []])
      })

      it('finds a hook after another call, a test inside a group with no body of its own, and a body after options, never a test with no body', { meta: { steps: 5147 } }, () => {
        const shown = (source: string): string[][] => {
          const { tests, hooks, inside } = runnersIn(source)
          return [[...tests, ...hooks].map(([label, fn]) => `${label} ${String(decodeReachKey(fn)?.[2])}`), inside.map(([outer]) => outer)]
        }
        const sources = ['foo(); beforeEach(() => {})', "describe('g', it('t', () => {}))", "it('t', { retry: 2 }, () => {}); it('todo')", "describe('only title'); beforeEach(() => {})", "it('t', globalFn)"]
        expect(sources.map(shown)).toEqual([
          [['a.test.ts::beforeEach 18'], []],
          [['a.test.ts::g > t 22'], []],
          [['a.test.ts::t 22'], []],
          [['a.test.ts::beforeEach 35'], []],
          [[], []],
        ])
      })

      it('finds nothing in a file that does not parse', { meta: { steps: 1 } }, () => {
        expect(runnersOf('a.test.ts', null)).toEqual({ tests: [], hooks: [], inside: [] })
      })
    },
  )
})
