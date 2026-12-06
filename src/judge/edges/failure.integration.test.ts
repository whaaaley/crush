import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, assert, beforeAll, describe, expect, it } from 'vite-plus/test'
import { recordPathOf } from './vitest.ts'
import { z } from 'zod'

// One project of two test files reaching the same sites, where one fails as it loads in the judge phase of a related record that names only the other.

const crushRoot = join(import.meta.dirname, '../../..')
const crushPackage = z.object({ devDependencies: z.object({ 'vite-plus': z.string() }) }).parse(JSON.parse(readFileSync(join(crushRoot, 'package.json'), 'utf8')))
const vitePlusRange = crushPackage.devDependencies['vite-plus']

const runKeys: ReadonlySet<string> = new Set(['HOME', 'TMPDIR'])

// The variables Vitest and Vite+ set for this run, and the `.bin` folders `vp run` puts on the path, would run the project on crush's copy, so the spawned run gets only the shell's basics.
const runPath = String(process.env.PATH)
  .split(delimiter)
  .filter((folder) => !folder.includes('node_modules'))
  .join(delimiter)
const runEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => runKeys.has(key))), PATH: runPath }

const sourceLines = ['export const rate = (n: number): number => {', '  if (n > 100) return 2', '  return 1', '}', '']

const head = ["import { describe, expect, inject, it } from 'vite-plus/test'", "import { rate } from './rate.ts'", '']
const catchingTest = "it('rates both sides', { meta: { keeps: 'baseline' } }, () => expect([rate(5), rate(100), rate(101), rate(200)]).toEqual([1, 1, 2, 2]))"
const narrowTest = "it('rates a small one', { meta: { keeps: 'baseline' } }, () => expect([rate(5)]).toEqual([1]))"
// The breaking file throws as it loads in the judge phase whenever BREAK is set.
const breakingLines = [...head, catchingTest, "if (process.env.BREAK && inject('crushPhase') === 'judge') throw new Error('judge collection broke')", '']
// A test the breaking file gains, which fails only when the verify phase reruns it, so the judge phase alone runs it clean.
const verifyTest = "it('holds once verified', { meta: { keeps: 'baseline' } }, () => { if (process.env.VERIFY_BREAK && inject('crushPhase') === 'verify') throw new Error('verify broke'); expect(rate(1)).toBe(1) })"
// A second test the breaking file gains after its first record.
const largeTest = "it('rates the large ones', { meta: { keeps: 'baseline' } }, () => expect([rate(100), rate(200)]).toEqual([1, 2]))"

const configLines = [
  `import { judgeProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.ts'))}`,
  '',
  "export default { test: { projects: [judgeProject({ root: import.meta.dirname, include: ['src/*.test.ts'], entries: ['src/rate.ts'], steps: false })] } }",
  '',
]

const runTimeoutMs = 120_000

describe('file failures', () => {
  let root = ''
  let afterOwed: unknown = null
  let afterPartial: unknown = null
  let afterWhole: unknown = null
  const run = (args: string[], env: Record<string, string> = {}): void => {
    spawnSync('vp', args, { cwd: root, env: { ...runEnv, ...env }, encoding: 'utf8', timeout: runTimeoutMs })
  }
  const record = ['test', '--run', '--mode', 'judge', '--project', 'judge']
  const relatedRecord = ['test', 'related', 'src/a.test.ts', '--run', '--mode', 'judge', '--project', 'judge']

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'crush-failure-'))
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'failure-demo', private: true, type: 'module', devDependencies: { 'vite-plus': vitePlusRange } }))
    writeFileSync(join(root, 'vite.config.ts'), configLines.join('\n'))
    writeFileSync(join(root, 'src/rate.ts'), sourceLines.join('\n'))
    writeFileSync(join(root, 'src/a.test.ts'), [...head, `describe('primary', () => ${catchingTest})`, `describe('backup', () => ${catchingTest})`, ''].join('\n'))
    writeFileSync(join(root, 'src/b.test.ts'), breakingLines.join('\n'))
    const install = spawnSync('vp', ['install', '--prefer-offline'], { cwd: root, env: runEnv, encoding: 'utf8' })
    assert(install.status === 0, `vp install failed in ${root}: ${install.stderr}`)
    run(record)
    writeFileSync(join(root, 'src/b.test.ts'), [...breakingLines, largeTest, ''].join('\n'))
    run(record)
    // A related record of the catching file judges every file again, so the breaking file's judge-phase load fails.
    writeFileSync(join(root, 'src/a.test.ts'), [...head, narrowTest, ''].join('\n'))
    run(relatedRecord, { BREAK: '1' })
    const readState = (): unknown => {
      using database = new DatabaseSync(recordPathOf(root), { readOnly: true })
      return database.prepare("select path from test_files where failure is not null and path = 'src/b.test.ts'").all()
    }

    afterOwed = readState()
    // A full record saves the breaking file's verify failure, which a related record then keeps.
    writeFileSync(join(root, 'src/a.test.ts'), [...head, `describe('primary', () => ${catchingTest})`, `describe('backup', () => ${catchingTest})`, ''].join('\n'))
    writeFileSync(join(root, 'src/b.test.ts'), [...breakingLines, verifyTest, ''].join('\n'))
    run(record)
    writeFileSync(join(root, 'src/b.test.ts'), [...breakingLines, verifyTest, largeTest, ''].join('\n'))
    run(record, { VERIFY_BREAK: '1' })
    writeFileSync(join(root, 'src/a.test.ts'), [...head, narrowTest, ''].join('\n'))
    run(relatedRecord, { VERIFY_BREAK: '1' })
    afterPartial = readState()
    writeFileSync(join(root, 'src/a.test.ts'), [...head, `describe('primary', () => ${catchingTest})`, `describe('backup', () => ${catchingTest})`, ''].join('\n'))
    run(record)
    afterWhole = readState()
  }, 900_000)

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('keeps a failure the judge phase found in a related record', () => {
    expect(afterOwed).toEqual([{ path: 'src/b.test.ts' }])
  })

  it('keeps a failure the verify phase found through a related record', () => {
    expect(afterPartial).toEqual([{ path: 'src/b.test.ts' }])
  })

  it('clears a failure once a record reruns the file clean', () => {
    expect(afterWhole).toEqual([])
  })
})
