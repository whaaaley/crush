import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { hashOf } from '../../record/record.operations.ts'
import { mergedOf, type Verdict } from '../judge.operations.ts'
import { recordPathOf } from './vitest.ts'

// Each test runs real records of a project in a temporary folder, and each record reads what the last one wrote to that project's record file, so the record cannot be in memory.

const crushRoot = join(import.meta.dirname, '../../..')

const rateSource = ['export const rate = (n: number): number => {', '  if (n > 100) return 2', '  return 1', '}', ''].join('\n')
const sizeSource = ['export const size = (n: number): string => {', "  if (n > 10) return 'big'", "  return 'small'", '}', ''].join('\n')
// Two groups that each tell a large rate from a small one, so this file catches the fork with a backup of its own.
const catchingSource = [
  "import { describe, expect, it } from 'vite-plus/test'",
  "import { rate } from './rate.ts'",
  '',
  "describe('large', () => it('doubles a large rate', () => expect(rate(200)).toBe(2)))",
  '',
  "describe('small', () => it('keeps a small rate', () => expect([rate(200), rate(5)]).toEqual([2, 1])))",
  '',
].join('\n')
// The same file once it no longer tells them apart.
const blindSource = ["import { expect, it } from 'vite-plus/test'", "import { rate } from './rate.ts'", '', "it('keeps a small rate', () => expect(rate(5)).toBe(1))", ''].join('\n')
const laterSource = ["import { expect, it } from 'vite-plus/test'", "import { rate } from './rate.ts'", '', "it('doubles a large rate too', () => expect(rate(200)).toBe(2))", ''].join('\n')
const sizeTestSource = ["import { expect, it } from 'vite-plus/test'", "import { size } from './size.ts'", '', "it('names a big size', () => expect([size(20), size(1)]).toEqual(['big', 'small']))", ''].join('\n')
const configSource = [
  "import { defineConfig } from 'vite-plus'",
  `import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.ts'))}`,
  '',
  "export default defineConfig({ test: { projects: [judgeProject, questionsProject, recordProject].map((factory) => factory({ root: import.meta.dirname, include: ['src/**/*.test.ts'], entries: [] })) } })",
  '',
].join('\n')

// The crush forcing `n > 100` true in `rate`, removing the small rate, which every large-rate test tells apart.
const forkKey = '["force-fork","src/rate.ts","rate","n > 100","true",0]'

const recordIn = (root: string, paths: string[] = []): void => {
  const related = paths.length ? ['related', ...paths] : []
  spawnSync('vp', ['test', ...related, '--run', '--project', 'judge'], { cwd: root, encoding: 'utf8' })
}

const partsIn = (root: string): ReturnType<typeof getJudged> => readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))

// Every site's verdict as the merge reads it from every stored part, leaving out the sites a file left to another's catch.
const mergedIn = (root: string): Map<string, Verdict> => mergedOf(partsIn(root).map(({ verdicts }) => verdicts))

// Each step records the project, a partial record naming paths, and reads the verdicts the merge would take from every stored part.
describe('All Incremental Record Tests', { timeout: 300_000 }, () => {
  const folder = mkdtempSync(join(tmpdir(), 'crush-incremental-'))
  const fresh = mkdtempSync(join(tmpdir(), 'crush-incremental-fresh-'))
  const write = (path: string, text: string): void => writeFileSync(join(folder, path), text)
  const forkOf = (): Verdict | undefined => mergedIn(folder).get(forkKey)
  const catchingFile = (): string | undefined => {
    const catcher = forkOf()?.catcher
    return partsIn(folder).find(({ tests }) => tests.some(({ key }) => key === catcher))?.file
  }

  beforeAll(() => {
    mkdirSync(join(folder, 'src'))
    write('package.json', '{ "type": "module" }\n')
    write('vite.config.ts', configSource)
    symlinkSync(join(crushRoot, 'node_modules'), join(folder, 'node_modules'))
    write('src/rate.ts', rateSource)
    write('src/size.ts', sizeSource)
    write('src/a.test.ts', catchingSource)
    write('src/b.test.ts', laterSource)
    write('src/size.test.ts', sizeTestSource)
  })

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true })
    rmSync(fresh, { recursive: true, force: true })
  })

  it('catches the fork on a first record in the first test file in path order', () => {
    recordIn(folder)
    expect([forkOf()?.status, catchingFile()]).toEqual(['caught', 'src/a.test.ts'])
  })

  it('gives the verdicts a fresh record gives after a rerun that changed nothing', () => {
    // Arrange
    recordIn(folder)
    for (const path of ['package.json', 'vite.config.ts', 'src']) cpSync(join(folder, path), join(fresh, path), { recursive: true })
    symlinkSync(join(crushRoot, 'node_modules'), join(fresh, 'node_modules'))

    // Act
    recordIn(fresh)

    // Assert
    expect(mergedIn(folder)).toEqual(mergedIn(fresh))
  })

  it('leaves the fork to the file that caught it when a later file is judged again', () => {
    write('src/b.test.ts', `${laterSource}\nit('touch', () => {})\n`)
    recordIn(folder)
    expect([forkOf()?.status, catchingFile()]).toEqual(['caught', 'src/a.test.ts'])
  })

  it('judges the fork caught by the later file once the catching file stops catching it', () => {
    write('src/a.test.ts', blindSource)
    write('src/b.test.ts', `${laterSource}\nit('touch', () => {})\nit('touch again', () => {})\n`)
    recordIn(folder)
    expect([forkOf()?.status, catchingFile()]).toEqual(['caught', 'src/b.test.ts'])
  })

  it('reruns a test file a partial record does not name once its own text changed, so the merge never reads its stale part, its catch taking over as the first in path order', () => {
    write('src/a.test.ts', catchingSource)
    recordIn(folder, ['src/size.ts'])
    expect(catchingFile()).toBe('src/a.test.ts')
  })

  it('reruns a test file whose part read a source a partial record does not name, once that source changed', () => {
    const edited = `${rateSource}\nexport const spare = 0\n`
    write('src/rate.ts', edited)
    recordIn(folder, ['src/size.ts'])
    const reads = partsIn(folder).flatMap(({ file, reads: each }) => (file === 'src/a.test.ts' ? each.filter(({ path }) => path === 'src/rate.ts').map(({ hash }) => hash) : []))
    expect(reads).toEqual([hashOf(edited)])
  })

  it('drops a deleted test file from the merge on a partial record, leaving its sites to the files that remain', () => {
    rmSync(join(folder, 'src/a.test.ts'))
    recordIn(folder, ['src/size.ts'])
    expect([partsIn(folder).some(({ file }) => file === 'src/a.test.ts'), catchingFile()]).toEqual([false, 'src/b.test.ts'])
  })
})
