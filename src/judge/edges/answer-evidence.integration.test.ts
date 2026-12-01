import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { type PlannedSite, plannedSitesOf, readCurrentOf } from '../../record/edges/record.testing.ts'
import { mergedOf } from '../judge.operations.ts'
import { recordPathOf } from './vitest.ts'

// Each record runs a real project in a temporary folder, whose record file the test reads back, so the record cannot be in memory.

const crushRoot = join(import.meta.dirname, '../../..')

const configSource = [
  "import { defineConfig } from 'vite-plus'",
  `import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.ts'))}`,
  '',
  "export default defineConfig({ test: { projects: [judgeProject, questionsProject, recordProject].map((factory) => factory({ root: import.meta.dirname, include: ['src/**/*.test.ts'], entries: ['src/rate.ts'], removableTests: 'all', steps: false })) } })",
  '',
].join('\n')
const rateSource = ['export const rate = (n: number): number => (n > 10 ? 2 : 1)', ''].join('\n')
const boundaryAnswer = 'tell|src/rate.ts|rate|0|n > 10'
const twoGroupsOf = (name: string): string => {
  return [
    "import { describe, expect, it } from 'vite-plus/test'",
    "import { rate } from './rate.ts'",
    `describe('${name} one', () => it('tells the rates apart', () => expect([rate(10), rate(11)]).toEqual([1, 2])))`,
    `describe('${name} two', () => it('tells them apart too', () => expect([rate(10), rate(11)]).toEqual([1, 2])))`,
    '',
  ].join('\n')
}

// Matches a question's id line in the report's output.
const questionIdPattern = /^\s+id: (.+)$/gm

const folders: string[] = []

const folderOf = (): string => {
  const folder = mkdtempSync(join(tmpdir(), 'crush-answer-evidence-'))
  folders.push(folder)
  mkdirSync(join(folder, 'src'))
  writeFileSync(join(folder, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(join(folder, 'vite.config.ts'), configSource)
  symlinkSync(join(crushRoot, 'node_modules'), join(folder, 'node_modules'))
  writeFileSync(join(folder, 'src/rate.ts'), rateSource)
  return folder
}

type Recorded = { ids: string[]; parts: ReturnType<typeof getJudged>; sites: Map<string, PlannedSite> }

// A record of the folder's project, with any variables its tests read set for that run alone.
const recordIn = (folder: string, variables: Record<string, string> = {}): Recorded => {
  spawnSync('vp', ['test', '--run', '--project', 'judge'], { cwd: folder, encoding: 'utf8', env: { ...process.env, ...variables } })
  const { stdout, stderr } = spawnSync('vp', ['test', '--run', '--project', 'questions'], { cwd: folder, encoding: 'utf8', env: { ...process.env, ...variables } })
  const ids = [...`${stdout}${stderr}`.matchAll(questionIdPattern)].map(([, id]) => id ?? '').toSorted()
  return readCurrentOf(recordPathOf(folder), (record) => ({ ids, parts: getJudged(record, { withHits: false }), sites: plannedSitesOf(record) }))
}

// Every site's merged status, catcher and backup, as the report reads them.
const mergedIn = ({ parts }: Recorded): [string, string, string, string][] => {
  return [...mergedOf(parts.map(({ verdicts }) => verdicts.filter(({ deferred }) => !deferred)))]
    .map(([key, { status, catcher, backup }]): [string, string, string, string] => [key, status, catcher ?? '', backup ?? ''])
    .toSorted(([left], [right]) => left.localeCompare(right))
}

describe('All Answer Evidence Tests', { timeout: 300_000 }, () => {
  afterAll(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
  })

  it("gives a warm record the verdicts and questions a cold record gives once a source's own test file arrives, since the new assignment applies before any reuse", () => {
    // Arrange
    const warm = folderOf()
    writeFileSync(join(warm, 'src/b.test.ts'), twoGroupsOf('b'))
    recordIn(warm)
    writeFileSync(join(warm, 'src/rate.test.ts'), twoGroupsOf('rate'))
    const cold = folderOf()
    writeFileSync(join(cold, 'src/b.test.ts'), twoGroupsOf('b'))
    writeFileSync(join(cold, 'src/rate.test.ts'), twoGroupsOf('rate'))

    // Act
    const warmRecord = recordIn(warm)
    const coldRecord = recordIn(cold)

    // Assert
    expect([mergedIn(warmRecord), warmRecord.ids]).toEqual([mergedIn(coldRecord), coldRecord.ids])
  })

  it("names no test failing without any mutant as a fresh load's catcher, so it neither catches the site nor answers for it", () => {
    // Arrange
    const folder = folderOf()
    const source = [
      "import { expect, it } from 'vite-plus/test'",
      "import { rate } from './rate.ts'",
      'const observed = rate(10)',
      `it('fails on the baseline', { meta: { answers: '${boundaryAnswer}' } }, () => expect(1).toBe(2))`,
      "it('only requires a number', () => expect(typeof observed).toBe('number'))",
      '',
    ].join('\n')
    writeFileSync(join(folder, 'src/a.test.ts'), source)

    // Act
    const { parts } = recordIn(folder)

    // Assert
    expect(parts.flatMap(({ verdicts }) => verdicts.flatMap(({ catcher, backup }) => [catcher, backup]).filter((test) => test === '["src/a.test.ts",[],"fails on the baseline",0]'))).toEqual([])
  })

  it('counts no catch from a suite hook that fails without any mutant, so a passing test beside it is never credited', () => {
    // Arrange
    const folder = folderOf()
    const source = [
      "import { beforeAll, describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './rate.ts'",
      'const observed = rate(10)',
      `it('first', { meta: { answers: '${boundaryAnswer}' } }, () => expect(typeof observed).toBe('number'))`,
      "describe('irrelevant', () => {",
      "  beforeAll(() => { throw new Error('always broken') })",
      "  it('never runs', () => {})",
      '})',
      '',
    ].join('\n')
    writeFileSync(join(folder, 'src/a.test.ts'), source)

    // Act
    const { parts, sites } = recordIn(folder)

    // Assert
    expect(parts.flatMap(({ verdicts }) => verdicts.filter(({ key, status }) => status === 'caught' && sites.get(key)?.code === 'n > 10'))).toEqual([])
  })

  it("judges a suite hook's evidence again once the hook comes to fail without any mutant, so no warm record keeps its credit", () => {
    // Arrange
    const folder = folderOf()
    const source = [
      "import { afterAll, describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './rate.ts'",
      'const observed = rate(10)',
      "describe('guard', () => {",
      "  afterAll(() => { if (process.env.CRUSH_FIXTURE_BROKEN === '1' || observed !== 1) throw new Error('guard failed') })",
      `  it('answer', { meta: { answers: '${boundaryAnswer}' } }, () => expect(typeof observed).toBe('number'))`,
      '})',
      '',
    ].join('\n')
    writeFileSync(join(folder, 'src/a.test.ts'), source)
    recordIn(folder)

    // Act
    const { parts, sites } = recordIn(folder, { CRUSH_FIXTURE_BROKEN: '1' })

    // Assert
    expect(parts.flatMap(({ verdicts }) => verdicts.filter(({ key, status }) => status === 'caught' && sites.get(key)?.code === 'n > 10'))).toEqual([])
  })

  it('counts no in-place catch from a suite hook that fails on its own, whatever the mutant', () => {
    // Arrange
    const folder = folderOf()
    const source = [
      "import { afterAll, describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './rate.ts'",
      'let runs = 0',
      "describe('guard', () => {",
      "  afterAll(() => { runs += 1; if (runs % 3 === 1) throw new Error('teardown failed') })",
      `  it('numeric', { meta: { answers: '${boundaryAnswer}' } }, () => expect(typeof rate(10)).toBe('number'))`,
      '})',
      '',
    ].join('\n')
    writeFileSync(join(folder, 'src/a.test.ts'), source)

    // Act
    const { parts, sites } = recordIn(folder)

    // Assert
    expect(parts.flatMap(({ verdicts }) => verdicts.filter(({ key, status }) => status === 'caught' && sites.get(key)?.code === 'n > 10'))).toEqual([])
  })

  it("counts no hook catch in a file where another suite's hook fails without any mutant, so a mutant moving its suites can never make a broken hook read as a catch", () => {
    // Arrange
    const folder = folderOf()
    const source = [
      "import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './rate.ts'",
      'const observed = rate(10)',
      "describe('load-dependent suite', () => {",
      '  beforeAll(() => expect(observed).toBe(1))',
      `  it('second', { meta: { answers: '${boundaryAnswer}' } }, () => expect(typeof observed).toBe('number'))`,
      '})',
      "describe('load-dependent suite', () => {",
      "  afterAll(() => { throw new Error('unrelated teardown') })",
      "  it('numeric sibling', () => expect(typeof observed).toBe('number'))",
      '})',
      '',
    ].join('\n')
    writeFileSync(join(folder, 'src/a.test.ts'), source)

    // Act
    const { parts } = recordIn(folder)

    // Assert
    expect(parts.some(({ verdicts }) => verdicts.some(({ status, catcher, backup }) => status === 'caught' && [catcher, backup].includes('["src/a.test.ts",["load-dependent suite"],"second",0]')))).toBe(false)
  })

  it('counts no catch from a suite hook that also fails without any mutant, even with every test under it passing', () => {
    // Arrange
    const folder = folderOf()
    const source = [
      "import { afterAll, describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './rate.ts'",
      'const observed = rate(10)',
      "describe('broken teardown', () => {",
      "  afterAll(() => { throw new Error('baseline teardown failed') })",
      `  it('only requires a number', { meta: { answers: '${boundaryAnswer}' } }, () => expect(typeof observed).toBe('number'))`,
      '})',
      '',
    ].join('\n')
    writeFileSync(join(folder, 'src/a.test.ts'), source)

    // Act
    const { parts, sites } = recordIn(folder)

    // Assert
    expect(parts.flatMap(({ verdicts }) => verdicts.filter(({ key, status }) => status === 'caught' && sites.get(key)?.code === 'n > 10'))).toEqual([])
  })

  it('counts no catch from a baseline-broken suite hook even when the mutant registers another suite ahead of it', () => {
    // Arrange
    const folder = folderOf()
    const source = [
      "import { afterAll, describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './rate.ts'",
      'const value = rate(10)',
      "if (value === 2) describe('optional', () => it('extra', () => {}))",
      "describe('broken', () => {",
      `  it('number', { meta: { answers: '${boundaryAnswer}' } }, () => expect(typeof value).toBe('number'))`,
      "  afterAll(() => { throw new Error('always fails') })",
      '})',
      '',
    ].join('\n')
    writeFileSync(join(folder, 'src/a.test.ts'), source)

    // Act
    const { parts, sites } = recordIn(folder)

    // Assert
    expect(parts.flatMap(({ verdicts }) => verdicts.filter(({ key, status }) => status === 'caught' && sites.get(key)?.code === 'n > 10'))).toEqual([])
  })

  it('never reuses a catch a fresh load made only by a suite hook running out of time', () => {
    // Arrange
    const folder = folderOf()
    const source = [
      "import { beforeAll, expect, it } from 'vite-plus/test'",
      "import { rate } from './rate.ts'",
      'const observed = rate(10)',
      'beforeAll(async () => {',
      '  if (observed !== 1) await new Promise((resolve) => setTimeout(resolve, 200))',
      '}, 60)',
      "it('accepts a numeric value', () => expect(typeof observed).toBe('number'))",
      '',
    ].join('\n')
    writeFileSync(join(folder, 'src/a.test.ts'), source)

    // Act
    const { parts } = recordIn(folder)

    // Assert
    const caught = parts.flatMap(({ verdicts }) => verdicts.filter(({ status }) => status === 'caught'))
    expect([caught.length > 0, caught.every(({ basis }) => basis.startsWith('timed-out:'))]).toEqual([true, true])
  })
})
