import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterAll, assert, beforeAll, describe, expect, it } from 'vite-plus/test'
import { DatabaseSync } from 'node:sqlite'
import { getFindings } from '../../explore/edges/explore.db.ts'
import { unitKeyOf } from '../../record/record.operations.ts'
import { openCurrentRecord, recordVersion } from '../../record/edges/record.db.ts'
import { recordPathOf } from './vitest.ts'
import { z } from 'zod'

// One project in a temporary folder goes from a record that leaves questions, through a record whose tests pass a gold order and an explore that finds its planted bug, to an edit that makes the record stale.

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

// A gold order of 100 or more reads a discount only basic orders have, which no test passes.
const sourceLines = [
  'const discounts: Record<string, { amount: number }> = { basic: { amount: 5 } }',
  '',
  'export const priceOf = (order: { tier: string; total: number }): number => {',
  "  if (order.total < 0) throw new Error('negative total')",
  '  if (order.total < 100) return order.total',
  '  const discount = discounts[order.tier] as { amount: number }',
  '  return order.total - discount.amount',
  '}',
  '',
  'export const label = (name: string, age: number): string => {',
  "  if (!name) return ''",
  "  if (age < 0) return ''",
  '  return name',
  '}',
  'export const band = (x: number): number => {',
  '  if (x > 100) return Math.sign(x - 150)',
  '  return Math.sign(50 - x)',
  '}',
]

const leavingTestLines = ["import { expect, it } from 'vite-plus/test'", "import { priceOf } from './price.ts'", '', "it('keeps a small gold total', () => {", "  expect(priceOf({ tier: 'gold', total: 3 })).toBe(3)", '})', '']
const stayingTestLines = ["import { band } from './price.ts'", "it('seeds another export without a finding', () => expect(band(200)).toBe(1))"]
const pathTestLines = [
  "import { band, label } from './price.ts'",
  "it('labels valid names and returns empty for missing names and negative ages', () => {",
  "  expect([label('', 3), label('a', -1), label('a', 3)]).toEqual(['', '', 'a'])",
  '})',
  "it('checks values on both sides of the band', () => {",
  '  expect([200, 5].map(band)).toEqual([1, 1])',
  '})',
]

// A constant in an edges folder, which crush never plans, so only the test that loads it records its text.
const edgesLines = ['export const zero = 0', '']

// The second record's tests import JSON with no attribute, which Vite resolves and Node's own loader refuses, so explore must load them as the record does.
const fullTestLines = [
  "import { writeFileSync } from 'node:fs'",
  "import { expect, inject, it } from 'vite-plus/test'",
  "import project from '../package.json'",
  "import { zero } from './edges/zero.ts'",
  "import { priceOf } from './price.ts'",
  '',
  'void project',
  '',
  "export const positive = (n: number): string => n >= 0 ? 'passed' : 'discarded'",
  '',
  "it('declares a property without running its test body during exploration', { meta: { explores: 'positive' } }, () => {",
  "  if (inject('crushPhase') === 'property') writeFileSync('property-ran', '')",
  "  expect(positive(1)).toBe('passed')",
  '})',
  '',
  "it('keeps a small gold total', { meta: { steps: 2 } }, () => {",
  "  expect(priceOf({ tier: 'gold', total: 3 })).toBe(3)",
  '})',
  '',
  "it('discounts a large basic total', { meta: { steps: 2 } }, () => {",
  "  expect(priceOf({ tier: 'basic', total: 100 })).toBe(95)",
  '})',
  '',
  "it('keeps a zero total', { meta: { steps: 2 } }, () => {",
  "  expect(priceOf({ tier: 'basic', total: zero })).toBe(zero)",
  '})',
  '',
  "it('refuses a negative total', { meta: { steps: 1 } }, () => {",
  "  if (inject('crushPhase') === 'property') writeFileSync('property-ran', '')",
  "  expect(() => priceOf({ tier: 'basic', total: -1 })).toThrow('negative total')",
  '})',
  '',
]

// An edges file that marks every call to it but the one its test makes, so a mark shows explore called into it.
const markLines = ["import { writeFileSync } from 'node:fs'", '', 'export const mark = (n: number): number => {', "  if (n !== 1) writeFileSync('edge-called', '')", '  return n', '}', '']

// A test file declaring a property whose calls reach the marking edges file, which explore must never call.
const edgePropertyLines = [
  "import { expect, it } from 'vite-plus/test'",
  "import { mark } from './edges/mark.ts'",
  '',
  "export const touches = (input: number): string => (mark(input) === input ? 'passed' : 'failed')",
  '',
  "it('marks its input', { meta: { explores: 'touches' } }, () => {",
  "  expect(touches(1)).toBe('passed')",
  '})',
  '',
]

const configLines = [
  `import { exploreProject, questionsProject, recordProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.ts'))}`,
  '',
  "const include = ['src/**/*.test.ts']",
  '',
  "const options = { root: import.meta.dirname, include, entries: ['src/price.ts', 'src/edges/zero.ts'], explore: { maxTotalTime: Number(process.env.EXPLORE_FIXTURE_SECONDS ?? 5) } }",
  "export default ({ mode }) => ({ test: { projects: mode === 'record' ? [recordProject(options)] : mode === 'explore' ? [exploreProject(options)] : mode === 'questions' ? [questionsProject(options)] : [{ test: { name: 'unit', include } }] } })",
  '',
]

const runTimeoutMs = 60_000

type Run = { status: number | null; output: string }

describe('explore', () => {
  let root = ''
  const runs = new Map<string, Run>()
  // The findings the explore of the second record left, read before a later step makes the record unreadable.
  let found: string[] = []
  // Whether the property pass ran a test of a file that declares no property, which the marker one of them writes shows.
  let propertyPassRan = true
  let propertySearched = false
  // Whether explore called into an edges file through a declared property, which the mark it leaves shows.
  let edgeCalled = true
  let markersLeft: unknown = null
  let versionLeft: unknown = null
  let interruptedFinding: string | null = null
  const run = (args: string[]): Run => {
    const { status, stdout, stderr, error } = spawnSync('vp', args, { cwd: root, env: runEnv, encoding: 'utf8', timeout: runTimeoutMs })
    return { status, output: `${stdout}${stderr}${error ? `\n${error.message}` : ''}` }
  }
  const record = ['test', '--run', '--mode', 'record', '--project', 'record']
  const explore = ['test', '--run', '--mode', 'explore', '--project', 'explore', '--sequence.seed', '7']
  const questions = ['test', '--run', '--mode', 'questions', '--project', 'questions']
  const interruptExplore = async (): Promise<void> => {
    using interrupted = new DatabaseSync(recordPathOf(root))
    interrupted.exec('delete from explore_findings')
    const child = spawn('vp', explore, { cwd: root, env: { ...runEnv, EXPLORE_FIXTURE_SECONDS: '0' }, detached: true, stdio: 'ignore' })
    const exited = once(child, 'exit')
    const pid = child.pid
    assert(pid, 'the unlimited Explore process started')
    const deadline = performance.now() + runTimeoutMs
    const finding = interrupted.prepare('select finding_key from explore_findings order by finding_key limit 1')
    while (performance.now() < deadline && child.exitCode === null && child.signalCode === null) {
      const key = finding.get()?.finding_key
      if (typeof key === 'string') {
        interruptedFinding = key
        break
      }
      // oxlint-disable-next-line no-await-in-loop -- poll for a committed finding while the subprocess is still running
      await wait(100)
    }
    if (child.exitCode === null && child.signalCode === null) process.kill(-pid, 'SIGINT')
    await exited
    runs.set('interrupted questions', run(questions))
  }

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'crush-explore-'))
    mkdirSync(join(root, 'src/edges'), { recursive: true })
    writeFileSync(join(root, 'src/edges/zero.ts'), edgesLines.join('\n'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'explore-demo', private: true, type: 'module', scripts: { questions: `vp ${questions.join(' ')}` }, devDependencies: { 'vite-plus': vitePlusRange } }))
    writeFileSync(join(root, 'vite.config.ts'), configLines.join('\n'))
    writeFileSync(join(root, 'src/price.ts'), sourceLines.join('\n'))
    writeFileSync(join(root, 'src/price.test.ts'), [...leavingTestLines, ...stayingTestLines].join('\n'))
    const install = spawnSync('vp', ['install', '--prefer-offline'], { cwd: root, env: runEnv, encoding: 'utf8' })
    assert(install.status === 0, `vp install failed in ${root}: ${install.stderr}`)
    run(record)
    runs.set('first record', run(explore))
    runs.set('first questions', run(questions))
    await interruptExplore()
    writeFileSync(join(root, 'src/price.test.ts'), [...fullTestLines, ...pathTestLines].join('\n'))
    writeFileSync(join(root, 'src/edges/mark.ts'), markLines.join('\n'))
    writeFileSync(join(root, 'src/edge.test.ts'), edgePropertyLines.join('\n'))
    runs.set('path record', run(record))
    runs.set('path questions', run(['run', 'questions']))
    // A finding of a target this explore never searches, which it must leave as it was.
    using seeded = new DatabaseSync(recordPathOf(root))
    seeded.exec("insert into explore_findings (finding_key, kind, file, line, function, input, target, source_hash) values ('src/price.ts:99', 'throw', 'src/price.ts', 99, 'gone', '[]', 'src/price.ts#gone', 'h')")
    runs.set('second record', run(explore))
    runs.set('second questions', run(questions))
    propertyPassRan = existsSync(join(root, 'property-ran'))
    edgeCalled = existsSync(join(root, 'edge-called'))
    const { data: opened, error } = openCurrentRecord(recordPathOf(root))
    assert(!error, error?.message)
    using recorded = opened
    propertySearched = Boolean(recorded.$client.prepare('select 1 from explore_runs where target_key = ?').get(unitKeyOf('src/price.test.ts', 'positive')))
    found = getFindings(recorded).map(({ key, kind }) => `${kind} ${key}`)
    runs.set('related', run(['test', 'related', '--run', '--mode', 'explore', '--project', 'explore', 'src/price.ts']))
    writeFileSync(join(root, 'src/edges/zero.ts'), [...edgesLines, '// edited', ''].join('\n'))
    runs.set('stale edges', run(explore))
    writeFileSync(join(root, 'src/edges/zero.ts'), edgesLines.join('\n'))
    writeFileSync(join(root, 'src/price.ts'), [...sourceLines, '// edited', ''].join('\n'))
    runs.set('stale', run(explore))
    writeFileSync(join(root, 'src/price.ts'), sourceLines.join('\n'))
    // A record still running leaves a worker's marker standing, which explore refuses on and leaves to it.
    const stopped = new DatabaseSync(recordPathOf(root))
    stopped.exec("insert into working (name) values ('a running worker')")
    runs.set('running', run(explore))
    stopped.exec("update meta set version = '18'")
    runs.set('old version', run(explore))
    // The record left as the explores found it, read before the next record rebuilds it.
    markersLeft = stopped.prepare('select name from working').all()
    versionLeft = stopped.prepare('select version from meta').get()
    stopped.close()
    // A source whose every export reaches an edges file leaves explore no target, which it must fail on rather than pass as a run that found nothing.
    writeFileSync(join(root, 'src/price.ts'), ["import { zero } from './edges/zero.ts'", ...sourceLines.map((line) => line.replace('order.total < 0', 'order.total < zero'))].join('\n'))
    writeFileSync(join(root, 'src/price.test.ts'), leavingTestLines.join('\n'))
    run(record)
    runs.set('no target', run(explore))
  }, 600_000)

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('shows a finding in questions when the record never reached merge', () => {
    expect(runs.get('first record')?.status).toBe(0)
    expect(runs.get('first record')?.output).not.toContain('Explore called')
    expect(runs.get('first questions')?.output).toContain('Explore called `priceOf`')
  })

  it('keeps a finding saved before Ctrl-C stops an unlimited explore', () => {
    expect(interruptedFinding).toBe('src/price.ts:4')
    expect(runs.get('interrupted questions')?.output).toContain('Explore called `priceOf`')
  })

  it('shows captured path findings only in questions', () => {
    const asked = runs.get('path questions')?.output
    expect(asked).toContain('src/price.ts:11  The recorded paths parting at')
    expect(asked).toContain('same-result|src/price.ts|label|')
    expect(asked).toContain('src/price.ts:16  Both recorded sides of')
    expect(asked).toContain('no-split|src/price.ts|band|')
    expect(asked).toContain('same-result|src/price.ts|band|')
    for (const run of ['path record', 'second record']) {
      expect(runs.get(run)?.output).not.toMatch(/(?:same-result|no-split)\|src\/price\.ts\|/)
    }
  })

  it('finds the planted bug the tests of the second record lead it to, asking at its throw site with the input that showed it, and keeps a finding of a target it never searched', () => {
    expect([runs.get('second questions')?.output.includes('src/price.ts:7'), found]).toEqual([true, ['throw src/price.ts:7', 'throw src/price.ts:99']])
  })

  it('never calls a declared property whose calls reach an edges file', () => {
    expect(edgeCalled).toBe(false)
  })

  it('runs the same search project for a related Explore command', () => {
    expect(runs.get('related')?.status, runs.get('related')?.output).toBe(0)
    expect(runs.get('related')?.output).toContain('explore.test.ts')
    expect(runs.get('related')?.output).not.toContain('Explore called')
  })

  it('searches a declared property without executing the recorded test bodies', () => {
    expect(propertySearched).toBe(true)
    expect(propertyPassRan).toBe(false)
  })

  it('loads a test file importing JSON with no attribute as the record does', () => {
    expect(runs.get('second record')?.output).not.toContain('needs an import attribute')
  })

  it('fails an explore that had no target to explore, naming why', () => {
    expect(runs.get('no target')?.output).toContain('explore explored no target')
  })

  it('refuses to explore a record made from other sources, naming the record that catches it up', () => {
    expect(runs.get('stale')?.output).toContain('other sources than these, so explore stops; run `vp run record:related src/price.ts` first')
  })

  it('refuses to explore a record whose tests loaded an edges file that has changed since', () => {
    expect(runs.get('stale edges')?.output).toContain('other sources than these, so explore stops; run `vp run record:related src/edges/zero.ts` first')
  })

  it('refuses to explore while a record still holds a marker, leaving the marker to its record', () => {
    expect([runs.get('running')?.output.includes('a record still holds 1 marker, so explore stops'), markersLeft]).toEqual([true, [{ name: 'a running worker' }]])
  })

  it('refuses to explore a record of another version, leaving it as it was', () => {
    expect([runs.get('old version')?.output.includes(`is version 18, not version ${recordVersion}`), versionLeft]).toEqual([true, { version: '18' }])
  })
})
