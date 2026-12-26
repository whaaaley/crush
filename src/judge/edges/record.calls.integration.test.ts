import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { getExportCalls } from '../../record/edges/calls.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { getPlan } from '../../record/edges/plan.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { pointKeyOf } from '../judge.operations.ts'
import { recordPathOf } from './vitest.ts'
import { recordAt, recordedOf } from './record.projects.testing.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: captured calls', () => {
  it("keeps an exported generator expression's calls by their arguments, its path cut, while its values stay as they were", () => {
    // Arrange
    const source = ['export const upTo = function* (n: number): Generator<number> {', '  for (let index = 1; index <= n; index += 1) yield index', '}', '']
    const tests = ["import { expect, it } from 'vite-plus/test'", "import { upTo } from './sign.ts'", "it('counts up', () => expect([...upTo(3)]).toEqual([1, 2, 3]))", '']

    // Act
    const { root } = recordedOf(tests, source)

    // Assert
    const calls = readCurrentOf(recordPathOf(root), (record) => getExportCalls(record)).map(({ args, isPathCut }) => ({ args, isPathCut }))
    expect(calls).toEqual([{ args: [3], isPathCut: true }])
  }, 240_000)

  it('keeps every function a passing test entered by its own name, a method, a helper behind a wrapper and a function exported under another name included', () => {
    // Arrange
    const sourceLines = [
      'export class C {',
      '  check(n: number): number {',
      '    return n',
      '  }',
      '}',
      'const helper = (n: number): number => n',
      'export const wrap = (n: number): number => helper(n)',
      'const f = (n: number): number => n',
      'export { f as alias }',
      '',
    ]
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { C, alias, wrap } from './sign.ts'", '', "it('calls each', () => {", '  expect(new C().check(1) + wrap(1) + alias(1)).toBe(3)', '})', '']

    // Act
    const { root } = recordedOf(testLines, sourceLines)

    // Assert
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(run?.entered.map(({ unit }) => unit).toSorted()).toEqual(['["src/sign.ts","C.check"]', '["src/sign.ts","f"]', '["src/sign.ts","helper"]', '["src/sign.ts","wrap"]'])
  }, 240_000)

  it('keeps no function a failing test alone entered, as a failing test shows nothing of what the code does', () => {
    // Arrange
    const sourceLines = ['export const f = (n: number): number => n', 'export const g = (n: number): number => n', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { f, g } from './sign.ts'", '', "it('passes', () => {", '  expect(f(1)).toBe(1)', '})', '', "it('fails', () => {", '  expect(g(1)).toBe(2)', '})', '']

    // Act
    const { root } = recordedOf(testLines, sourceLines)

    // Assert
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(run?.entered).toEqual([{ unit: '["src/sign.ts","f"]', testKey: '["src/sign.test.ts",[],"passes",0]' }])
  }, 240_000)

  it("keeps each call a baseline made to a source's export, with its arguments, result and the fork side it took, and none a rerun made", () => {
    // Arrange
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', "it('signs a positive', () => {", "  expect(sign(1)).toBe('positive')", '})', '']

    // Act
    const { root } = recordedOf(testLines)

    // Assert
    const { calls, point } = readCurrentOf(recordPathOf(root), (record) => {
      const source = getPlan(record).files.find(({ path }) => path === 'src/sign.ts')
      const decision = source?.points[0]?.decision
      return { calls: getExportCalls(record), point: decision ? pointKeyOf('src/sign.ts', decision) : undefined }
    })
    expect(calls).toEqual([
      {
        file: 'src/sign.test.ts',
        exportKey: '["src/sign.ts","sign"]',
        position: 0,
        testKey: '["src/sign.test.ts",[],"signs a positive",0]',
        parent: null,
        depth: 0,
        args: [1],
        outcome: 'returned',
        result: 'positive',
        thrownAt: null,
        steps: [{ step: 1, siteKey: point, side: 'true', passes: 1 }],
        path: [{ step: 1, siteKey: point, side: 'true', passes: 1 }],
        isPathCut: false,
      },
    ])
  }, 120_000)

  it('keys a call made while the file loads or in a suite hook by the file and suite, as no test made it', () => {
    // Arrange
    const testLines = [
      "import { beforeAll, describe, expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      'sign(2)',
      '',
      "describe('signs', () => {",
      '  beforeAll(() => {',
      '    sign(3)',
      '  })',
      '',
      "  it('a positive', () => {",
      "    expect(sign(1)).toBe('positive')",
      '  })',
      '})',
      '',
    ]

    // Act
    const { root } = recordedOf(testLines)

    // Assert
    const calls = readCurrentOf(recordPathOf(root), getExportCalls)
    expect(calls.map(({ testKey, args }) => [testKey, args])).toEqual([
      ['["src/sign.test.ts",null]', [2]],
      ['["src/sign.test.ts",["signs"]]', [3]],
      ['["src/sign.test.ts",["signs"],"a positive",0]', [1]],
    ])
  }, 120_000)

  it('keeps what a declared async export resolved or rejected with, and where its throw came from', () => {
    // Arrange
    const sourceLines = ['export async function later(n: number): Promise<number> {', '  await null', '  if (n > 0) return n', "  throw new Error('none')", '}', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { later } from './sign.ts'", '', "it('waits', async () => {", '  expect(await later(2)).toBe(2)', "  await expect(later(0)).rejects.toThrow('none')", '})', '']

    // Act
    const { root } = recordedOf(testLines, sourceLines)

    // Assert
    const calls = readCurrentOf(recordPathOf(root), getExportCalls)
    expect(calls.map(({ exportKey, outcome, result, thrownAt }) => [exportKey, outcome, result, thrownAt])).toEqual([
      ['["src/sign.ts","later"]', 'returned', 2, null],
      ['["src/sign.ts","later"]', 'threw', { name: 'Error', message: 'none' }, 'src/sign.ts:4'],
    ])
  }, 120_000)

  it('keeps each test file its own calls when a worker runs several, none carried from the file before', () => {
    // Arrange
    const testLinesOf = (n: number): string[] => ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', `it('signs ${n}', () => {`, `  expect(sign(${n})).toBe('positive')`, '})', '']
    const { root } = recordedOf(testLinesOf(1))
    // Three workers share four files, so at least one worker runs a second file.
    for (const n of [2, 3, 4]) writeFileSync(join(root, `src/sign${n}.test.ts`), testLinesOf(n).join('\n'))

    // Act
    recordAt(root, [])

    // Assert
    const files = readCurrentOf(recordPathOf(root), getExportCalls).map(({ file }) => file)
    expect(files).toEqual(['src/sign.test.ts', 'src/sign2.test.ts', 'src/sign3.test.ts', 'src/sign4.test.ts'])
  }, 240_000)
})
