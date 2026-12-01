import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vite-plus/test'
import { asc } from 'drizzle-orm'
import { testFiles } from '../../crush.tables.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { mergedOf } from '../judge.operations.ts'
import type { RemovableTests } from '../judge.schema.ts'
import { recordPathOf } from './vitest.ts'

// Each record runs a real project in a temporary folder, whose record file the merge reads back, so the record cannot be in memory.

const crushRoot = join(import.meta.dirname, '../../..')

const rateSource = ['export const rate = (n: number): number => {', '  if (n > 100) return 2', '  if (n > 10) return 3', '  return 1', '}', ''].join('\n')
// Three files whose tests all tell every rate apart, so any could catch each site and a removal question asks about the spares; every file but one loads late, so that one finishes first.
const testSourceOf = (name: string, isDelayed: boolean): string => {
  return [
    "import { describe, expect, it } from 'vite-plus/test'",
    "import { rate } from './rate.ts'",
    '',
    isDelayed ? 'await new Promise((resolve) => setTimeout(resolve, 3000))' : '',
    `describe('${name} large', () => it('doubles a large rate', () => expect(rate(200)).toBe(2)))`,
    '',
    `describe('${name} rest', () => it('keeps the other rates', () => expect([rate(101), rate(100), rate(50), rate(11), rate(10), rate(5)]).toEqual([2, 3, 3, 3, 1, 1])))`,
    '',
  ].join('\n')
}
const configOf = (removableTests: RemovableTests): string => {
  return [
    "import { defineConfig } from 'vite-plus'",
    `import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.ts'))}`,
    '',
    `export default defineConfig({ test: { projects: [judgeProject, questionsProject, recordProject].map((factory) => factory({ root: import.meta.dirname, include: ['src/**/*.test.ts'], entries: ['src/rate.ts'], removableTests: '${removableTests}' })) } })`,
    '',
  ].join('\n')
}

// Matches a question's id line, and a removal question's line naming what its test catches first and what else catches it, in the report's output.
const questionLinePattern = /^\s+(id: .+|catches \d+ changes first, also caught by .+)$/gm

const folders: string[] = []

type Recorded = { lines: string[]; verdicts: [string, string, string, string][]; finished: string[] }

// A cold record of the fixture with every file but `first` delayed, as its questions' ids and removal counts, and every site's merged status, catcher and backup.
const recordOf = (removableTests: RemovableTests, first: 'a' | 'c'): Recorded => {
  const folder = mkdtempSync(join(tmpdir(), 'crush-settle-order-'))
  folders.push(folder)
  mkdirSync(join(folder, 'src'))
  writeFileSync(join(folder, 'package.json'), '{ "type": "module" }\n')
  writeFileSync(join(folder, 'vite.config.ts'), configOf(removableTests))
  symlinkSync(join(crushRoot, 'node_modules'), join(folder, 'node_modules'))
  writeFileSync(join(folder, 'src/rate.ts'), rateSource)
  writeFileSync(join(folder, 'src/a.test.ts'), testSourceOf('a', first !== 'a'))
  writeFileSync(join(folder, 'src/b.test.ts'), testSourceOf('b', true))
  writeFileSync(join(folder, 'src/c.test.ts'), testSourceOf('c', first !== 'c'))
  spawnSync('vp', ['test', '--run', '--project', 'record'], { cwd: folder, encoding: 'utf8' })
  spawnSync('vp', ['test', '--run', '--project', 'judge'], { cwd: folder, encoding: 'utf8' })
  const { stdout, stderr } = spawnSync('vp', ['test', '--run', '--project', 'questions'], { cwd: folder, encoding: 'utf8' })
  const lines = [...`${stdout}${stderr}`.matchAll(questionLinePattern)].map(([, line]) => line ?? '').toSorted()
  const parts = readCurrentOf(recordPathOf(folder), (record) => getJudged(record, { withHits: false }))
  const merged = mergedOf(parts.map(({ verdicts }) => verdicts.filter(({ deferred }) => !deferred)))
  const verdicts = [...merged].map(([key, { status, catcher, backup }]): Recorded['verdicts'][number] => [key, status, catcher ?? '', backup ?? '']).toSorted(([left], [right]) => left.localeCompare(right))
  // A cold record adds each test file's row as its judging first saves its part, so the ids give the order files finished.
  const rows = readCurrentOf(recordPathOf(folder), (record) => record.select({ path: testFiles.path }).from(testFiles).orderBy(asc(testFiles.id)).all())
  return { lines, verdicts, finished: rows.map(({ path }) => path) }
}

describe('All Settle Order Tests', { timeout: 300_000 }, () => {
  afterAll(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
  })

  it('asks removal questions of the spare tests under removableTests all', () => {
    expect(recordOf('all', 'a').lines.some((line) => line.startsWith('id: test|'))).toBe(true)
  })

  for (const removableTests of ['answers', 'all'] as const) {
    it(`gives the same verdicts and asks the same questions whichever file finishes first, under removableTests ${removableTests}`, () => {
      // Act
      const aFirst = recordOf(removableTests, 'a')
      const cFirst = recordOf(removableTests, 'c')

      // Assert
      expect([aFirst.finished[0], cFirst.finished[0]]).toEqual(['src/a.test.ts', 'src/c.test.ts'])
      const { finished: _aOrder, ...aResult } = aFirst
      const { finished: _cOrder, ...cResult } = cFirst
      expect(cResult).toEqual(aResult)
    })
  }
})
