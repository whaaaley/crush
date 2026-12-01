import { describe, expect, it } from 'vite-plus/test'
import { parsedOf } from '../../utils/ast.testing.ts'
import { namedFunctionsIn } from './functions.ts'
import { pathsOf } from './paths.ts'
import { dataOf } from '../../utils/safe.testing.ts'

let parses = 0

const functionsFor = (source: string): { name: string; start: number; end: number }[] => {
  const parsed = parsedOf(source, `functions-${parses++}.ts`)
  return namedFunctionsIn(source, parsed, dataOf(pathsOf(parsed))).map(({ name, node }) => ({ name, start: node.start, end: node.end }))
}

describe('functions', () => {
  it('omits an imported router handler from the functions declared in this file', { meta: { steps: 3641 } }, () => {
    const functions = functionsFor("import { listHandler } from './h.ts'; export const r = router({ list: t.procedure.query(listHandler) })")
    expect(functions).toEqual([])
  })

  it('an exported class method keeps its class qualified caller name', { meta: { steps: 1609 } }, () => {
    expect(functionsFor('export class A { run(){} }')).toEqual([{ name: 'A.run', start: 20, end: 24 }])
  })

  it('entry handlers and later declarations are listed in source order', { meta: { steps: 2048 } }, () => {
    expect(functionsFor("s.tool('go', () => 1); function z(){}")).toEqual([
      { name: 'tool:go', start: 13, end: 20 },
      { name: 'z', start: 23, end: 37 },
    ])
  })

  it('an arrow starting at its parameter keeps its whole handler span', { meta: { steps: 2345 } }, () => {
    expect(functionsFor('const r = {read:p.query(a=>a)}')).toEqual([{ name: 'procedure:read', start: 24, end: 28 }])
  })

  it('an unnamed default function is a function under its default entry', { meta: { steps: 692 } }, () => {
    expect(functionsFor('export default () => 1')).toEqual([{ name: 'default', start: 15, end: 22 }])
  })

  it('a repeated handler name takes its own key while the first keeps its name', { meta: { steps: 2869 } }, () => {
    expect(functionsFor("s.tool('read', () => 1); s.tool('read', () => 2)")).toEqual([
      { name: 'tool:read', start: 15, end: 22 },
      { name: 'tool:read (L1C40)', start: 40, end: 47 },
    ])
  })

  it('a declaration and a function-valued variable keep their names and exact source spans', { meta: { steps: 1533 } }, () => {
    expect(functionsFor('function a() {}\nconst b = () => 1')).toEqual([
      { name: 'a', start: 0, end: 15 },
      { name: 'b', start: 26, end: 33 },
    ])
  })

  it('named and default exports use the function start and a variable names its function expression', { meta: { steps: 2890 } }, () => {
    expect(functionsFor('export function f(){}\nexport default function g(){}\nexport const h = (function inner(){})')).toEqual([
      { name: 'f', start: 7, end: 21 },
      { name: 'g', start: 37, end: 51 },
      { name: 'h', start: 70, end: 88 },
    ])
  })

  it('a top-level class method keeps the same qualified caller name as calls', { meta: { steps: 1398 } }, () => {
    expect(functionsFor('class A { run(){} }')).toEqual([{ name: 'A.run', start: 13, end: 17 }])
  })

  it('re-exports, patterns and variables without functions add no named function', { meta: { steps: 3203 } }, () => {
    expect(functionsFor("export { x } from './x.ts'; const { a } = {}; let b; const c = 1;")).toEqual([])
  })

  it('an entry after one already listed is still named', { meta: { steps: 2260 } }, () => {
    expect(functionsFor('export const a = () => 1\nexport default { fetch: () => 2 }')).toEqual([
      { name: 'a', start: 17, end: 24 },
      { name: 'fetch', start: 49, end: 56 },
    ])
  })

  it('an unnamed default function goes by its entry alone', { meta: { steps: 702 } }, () => {
    expect(functionsFor('export default function () {}')).toEqual([{ name: 'default', start: 15, end: 29 }])
  })

  it('a method of an unnamed default class goes by its entry alone', { meta: { steps: 1434 } }, () => {
    expect(functionsFor('export default class { run() {} }')).toEqual([{ name: 'run', start: 26, end: 31 }])
  })

  it("a class's field, quoted method and overload signature name no function", { meta: { steps: 4445 } }, () => {
    expect(functionsFor("class A {\n  x = () => 1\n  'q'() {}\n  run(a: number): void\n  run(a: unknown) {}\n}").map(({ name }) => name)).toEqual(['A.run'])
  })

  it('a pattern written from a function names no function', { meta: { steps: 1448 } }, () => {
    expect(functionsFor('const { length } = () => 1')).toEqual([])
  })
})
