import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterAll, assert, beforeAll, describe, expect, it } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { openCurrentRecord } from '../../record/edges/record.db.ts'
import { getVerified } from '../../record/edges/verified.db.ts'
import { recordPathOf } from './vitest.ts'
import { z } from 'zod'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

const crushRoot = join(import.meta.dirname, '../../..')
const crushPackage = z.object({ devDependencies: z.object({ 'vite-plus': z.string() }) }).parse(JSON.parse(readFileSync(join(crushRoot, 'package.json'), 'utf8')))
const vitePlusRange = crushPackage.devDependencies['vite-plus']

it('types test metadata in a consumer importing the plugin', () => {
  const root = mkdtempSync(join(tmpdir(), 'crush-consumer-types-'))
  const config = { extends: join(crushRoot, 'tsconfig.json'), files: ['consumer.ts'], include: [] }
  const source = [
    "import { it } from 'vite-plus/test'",
    `import { recordProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.npm.ts'))}`,
    "recordProject({ root: import.meta.dirname, include: ['*.test.ts'], entries: [] })",
    "it('answers a question', { meta: { steps: 1, stepsReason: 'reads one item', answers: 'a question', keeps: 'covers the API' } }, () => {})",
  ]

  try {
    symlinkSync(join(crushRoot, 'node_modules'), join(root, 'node_modules'))
    writeFileSync(join(root, 'tsconfig.json'), JSON.stringify(config))
    writeFileSync(join(root, 'consumer.ts'), source.join('\n'))
    const { status, stdout, stderr, error } = spawnSync('pnpm', ['exec', 'tsc', '-p', root], { cwd: crushRoot, encoding: 'utf8', timeout: 60_000 })
    expect(status, error?.message ?? `${stdout}${stderr}`).toBe(0)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}, 120_000)

const runKeys: ReadonlySet<string> = new Set(['HOME', 'TMPDIR', 'NO_COLOR'])

// The variables Vitest and Vite+ set for this run, and the `.bin` folders `vp run` puts on the path, would run the project on crush's copy, so the spawned run gets only the shell's basics.
const runPath = String(process.env.PATH)
  .split(delimiter)
  .filter((folder) => !folder.includes('node_modules'))
  .join(delimiter)
const runEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => runKeys.has(key))), PATH: runPath }

const sourceLines = ['export const signOf = (n: number): string => (n > 0 ? "positive" : "other")', '']

const weakTestLines = ["import { expect, it } from 'vite-plus/test'", "import { signOf } from './sign.ts'", '', "it('gives a string', () => {", "  expect(typeof signOf(1)).toBe('string')", '})', '']

const flakyTestLines = [
  "import { expect, it } from 'vite-plus/test'",
  "import { signOf } from './sign.ts'",
  '',
  'let runs = 0',
  '',
  "it('passes only its first run', () => {",
  '  runs += 1',
  "  expect([signOf(1), runs]).toEqual(['positive', 1])",
  '})',
  '',
]

// The projects as crush gives them, or with the runner handed crush's own copy after crush's plugin resolves the project's, as a mismatched install would.
const configLinesOf = (mismatch: string | null): string[] => {
  const lines = [
    `import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.ts'))}`,
    '',
    "const projects = [judgeProject, questionsProject, recordProject].map((factory) => factory({ root: import.meta.dirname, include: ['src/**/*.test.ts'], entries: [] }))",
  ]
  if (mismatch) {
    // Crush's plugin resolves its copy concurrently, so the mismatch waits for that before replacing it, failing rather than hanging when crush never sets it.
    lines.push(`const mismatch = { name: 'mismatch', configureVitest: async ({ project }) => {`)
    lines.push('  for (let tries = 0; !project.getProvidedContext().crushVitest; tries += 1) {')
    lines.push("    if (tries > 500) throw new Error('crush never provided crushVitest')")
    lines.push('    await new Promise((resolve) => setTimeout(resolve, 10))')
    lines.push('  }')
    lines.push(`  project.provide('crushVitest', ${JSON.stringify(mismatch)})`)
    lines.push('} }')
    lines.push("for (const project of projects) if (project.test.name === 'judge') project.plugins.push(mismatch)")
  }

  lines.push('', 'export default { test: { projects } }', '')
  return lines
}

const mixedTestLines = [
  "import { expect, it } from 'vite-plus/test'",
  "import { signOf } from './sign.ts'",
  '',
  "it('names a positive number', () => {",
  "  expect(signOf(1)).toBe('positive')",
  '})',
  '',
  "it('names zero positive', () => {",
  "  expect(signOf(0)).toBe('positive')",
  '})',
  '',
]

// Seven runs share the setup's limit, so each is cut off well inside it and a hang fails as a run.
const runTimeoutMs = 30_000

// A run's judged and joint-check parts as the project's record holds them, none when the run left no record.
const partsOf = (root: string): { judged: ReturnType<typeof getJudged>; verified: ReturnType<typeof getVerified> } => {
  const { data: opened, error } = openCurrentRecord(recordPathOf(root))
  if (error) return { judged: [], verified: [] }
  using record = opened
  return { judged: getJudged(record, { withHits: false }), verified: getVerified(record) }
}

// A run's exit, output and the parts it left, read as it ends since a later run in the same project rewrites them.
type Run = { status: number | null; output: string; statuses: Set<string>; verified: number }

// A project with its own install of vite-plus, apart from crush's, recorded through crush's `record`.
const projectOf = (testLines: string[]): string => {
  const root = mkdtempSync(join(tmpdir(), 'crush-own-vitest-'))
  mkdirSync(join(root, 'src'))
  const scripts = { record: 'vp test --run' }
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'own-vitest', private: true, type: 'module', scripts, devDependencies: { 'vite-plus': vitePlusRange } }))
  writeFileSync(join(root, 'src/sign.ts'), sourceLines.join('\n'))
  writeFileSync(join(root, 'src/sign.test.ts'), testLines.join('\n'))
  const install = spawnSync('vp', ['install', '--prefer-offline'], { cwd: root, env: runEnv, encoding: 'utf8' })
  if (install.status !== 0) rmSync(root, { recursive: true, force: true })
  assert(install.status === 0, `vp install failed in ${root}: ${install.stderr}`)

  return root
}

const runIn = (root: string, configLines: string[], args: string[]): Run => {
  writeFileSync(join(root, 'vite.config.ts'), configLines.join('\n'))
  const judgedRun = spawnSync('vp', args, { cwd: root, env: runEnv, encoding: 'utf8', timeout: runTimeoutMs })
  const report = spawnSync('vp', ['test', '--run', '--project', 'questions'], { cwd: root, env: runEnv, encoding: 'utf8', timeout: runTimeoutMs })
  const status = judgedRun.status || report.status
  const stdout = judgedRun.stdout + report.stdout
  const stderr = judgedRun.stderr + report.stderr
  const { judged, verified } = partsOf(root)
  return { status, output: `${stdout}${stderr}`, statuses: new Set(judged.flatMap(({ verdicts }) => verdicts.map(({ status: verdict }) => verdict))), verified: verified.length }
}

const scorePattern = /score \d+%: \d+ of \d+ sites caught/

describe('command projects', () => {
  const roots: string[] = []
  const runs = new Map<string, Run>()

  beforeAll(() => {
    const crushCopy = new URL(import.meta.resolve('vite-plus/test')).pathname
    const record = ['test', '--run', '--project', 'judge']
    const [weak, flaky, mixed, mismatched] = [weakTestLines, flakyTestLines, mixedTestLines, weakTestLines].map(projectOf)
    assert(weak && flaky && mixed && mismatched, 'a project was never made')
    roots.push(weak, flaky, mixed, mismatched)
    runs.set('weak', runIn(weak, configLinesOf(null), record))
    runs.set('flaky', runIn(flaky, configLinesOf(null), record))
    runs.set('mixed', runIn(mixed, configLinesOf(null), record))
    runs.set('good', runIn(mismatched, configLinesOf(null), record))
    runs.set('mismatched', runIn(mismatched, configLinesOf(crushCopy), record))
    runs.set('good again', runIn(mismatched, configLinesOf(null), record))
  }, 300_000)

  afterAll(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true })
  })

  const runOf = (name: string): Run => {
    const run = runs.get(name)
    assert(run, `the ${name} run never ran`)
    return run
  }

  it('records a project with its own vite-plus install through every phase on that install, so a side no test checks survives to the report', () => {
    const { statuses, output } = runOf('weak')
    expect([statuses.has('survived'), output.includes('Cannot read properties'), scorePattern.test(output)], output).toEqual([true, false, true])
  })

  it('judges no site with a test that fails its rerun with nothing forced, and fails the report naming that test', () => {
    const { statuses, output } = runOf('flaky')
    expect([[...statuses], output.includes('passes only its first run, so it judges nothing'), output.includes(': fails when rerun with nothing changed')], output).toEqual([['unreached'], true, true])
  })

  it("reaches the report when a project's own test fails", () => {
    const { status, output } = runOf('mixed')
    expect([status === 0, scorePattern.test(output)], output).toEqual([false, true])
  })

  it('fails the run and clears earlier verdicts when the runner loads a different Vitest copy', () => {
    const good = runOf('good')
    const { status, output, statuses } = runOf('mismatched')
    const facts = [scorePattern.test(good.output), status === 0, statuses.size, output.includes('No test suite found in file'), output.includes('verified against every test')]
    expect(facts, output).toEqual([true, false, 0, true, false])
  })

  it('records fully again once the copies match after a refused run', () => {
    const { status, output } = runOf('good again')
    expect([status, scorePattern.test(output)], output).toEqual([1, true])
  })
})
