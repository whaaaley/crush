import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { getSiteVerdicts } from '../../record/edges/site-verdicts.db.ts'
import { currentRecordOf, type PlannedSite, plannedSitesOf } from '../../record/edges/record.testing.ts'
import { recordPathOf } from './vitest.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

const crushRoot = join(import.meta.dirname, '../../..')

// A project where price.test.ts reaches rate.ts only through price.ts, and rate.ts holds a function no test runs.
const rateSource = ['export const rate = (n: number): number => {', '  if (n > 100) return 2', '  return 1', '}', '', 'export const spare = (n: number): number => {', '  if (n > 0) return n', '  return 0', '}', ''].join('\n')
const priceSource = ["import { rate } from './rate.ts'", '', 'export const price = (n: number): number => n * rate(n)', ''].join('\n')
const testSource = [
  "import { expect, it } from 'vite-plus/test'",
  "import { price } from './price.ts'",
  '',
  "it('grows a large price', () => expect(price(20)).toBeGreaterThan(15))",
  '',
  "it('keeps a small price', () => expect(price(5)).toBe(5))",
  '',
].join('\n')
const configSource = [
  `import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(crushRoot, 'src/judge/edges/plugin.ts'))}`,
  '',
  "export default { test: { projects: [judgeProject, questionsProject, recordProject].map((factory) => factory({ root: import.meta.dirname, include: ['src/**/*.test.ts'], entries: [] })) } }",
  '',
].join('\n')

// Each verdict of the last run by its site key: its status, the units it read, and whether the record supplied it.
type Judged = Map<string, { status: string; reads: string[]; reused: boolean; site: PlannedSite | undefined }>

type Verdict = NonNullable<ReturnType<Judged['get']>>

type Project = { folder: string; write: (path: string, text: string) => void; record: () => Judged; remove: () => void }

// A project in a folder of its own that crush records, its files written by path.
const projectOf = (): Project => {
  const folder = mkdtempSync(join(tmpdir(), 'crush-basis-'))
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), text)
  }

  write('package.json', '{ "type": "module" }\n')
  write('vite.config.ts', configSource)
  symlinkSync(join(crushRoot, 'node_modules'), join(folder, 'node_modules'))
  // The record exits failing while questions stay open, as they do here, so a run is read from the parts the record holds.
  const record = (): Judged => {
    spawnSync('vp', ['test', '--run', '--project', 'judge'], { cwd: folder, encoding: 'utf8' })
    using store = currentRecordOf(recordPathOf(folder))
    const sites = plannedSitesOf(store)
    const verdicts = getJudged(store, { withHits: false }).flatMap(({ verdicts: each }) => each)
    const readsOf = getSiteVerdicts(
      store,
      verdicts.map(({ key }) => key),
    )
    return new Map(verdicts.map(({ key, status, isReused }) => [key, { site: sites.get(key), status, reads: readsOf.get(key)?.readUnits ?? [], reused: isReused }] as const))
  }
  const remove = (): void => rmSync(folder, { recursive: true, force: true })
  return { folder, write, record, remove }
}

// Whether a record after an edit gives every site the verdict a fresh record gives it, for a project of these files and one edit to one of them.
const agreesWithFresh = (files: Record<string, string>, path: string, from: string, to: string): boolean => {
  const project = projectOf()
  for (const [each, text] of Object.entries(files)) project.write(each, text)
  project.record()
  project.write(path, (files[path] ?? '').replace(from, to))
  const kept = project.record()
  rmSync(join(project.folder, '.crush'), { recursive: true, force: true })
  const fresh = project.record()
  project.remove()
  return fresh.size > 0 && [...fresh].every(([key, { status }]) => kept.get(key)?.status === status)
}

// A limit a test sets and the code under test reads, as plain state no witness enters the code of.
const limitSource = ['let limit = 0', 'export const setLimit = (n: number): void => {', '  limit = n', '}', 'export const over = (n: number): boolean => n > limit', ''].join('\n')
const limitTestOf = (body: string): string => ["import { beforeEach, expect, it } from 'vite-plus/test'", "import { over, setLimit } from './c.ts'", body, ''].join('\n')

// The verdict of the one site whose code and replacement are these.
const verdictOf = (judged: Judged, code: string, replacement: string): Verdict | undefined => [...judged.values()].find(({ site }) => site?.code === code && site.replacement === `(${replacement})`)

// A handler one test installs and another calls: the caller's reruns run the installed closure without entering the function that made it.
const handlerSource = [
  'let handler = (b: boolean): number => (b ? 0 : 0)',
  'export const install = (): void => {',
  '  handler = (b: boolean): number => (b ? 1 : 1)',
  '}',
  'export const run = (x: number): number => handler(x > 0)',
  '',
].join('\n')
const handlerTestSource = [
  "import { expect, it } from 'vite-plus/test'",
  "import { install, run } from './h.ts'",
  '',
  "it('installs', () => {",
  '  install()',
  '  expect(1).toBe(1)',
  '})',
  '',
  "it('runs', () => expect(run(0)).toBe(1))",
  '',
].join('\n')

// A checker made as its source loads: a rerun calls it without entering the function that made it.
const makerSource = ['const make = (): ((x: number) => number) => {', '  const k = 1', '  return (x: number): number => (x > 0 ? k : 0)', '}', '', 'export const check = make()', ''].join('\n')
const makerTestSource = ["import { expect, it } from 'vite-plus/test'", "import { check } from './m.ts'", '', "it('gives nothing up to zero', () => expect(check(-1) + check(0)).toBe(0))", ''].join('\n')

// A loop a mutant can make endless, which only the step limit stops.
const counterSource = ['export const count = (n: number): number => {', '  let i = 0', '  while (i < n) i++', '  return i', '}', ''].join('\n')
const counterTestSource = ["import { expect, it } from 'vite-plus/test'", "import { count } from './c.ts'", '', "it('counts up to its bound', () => expect(count(3)).toBe(3))", ''].join('\n')

// Two tests of one file reaching apart, so each witnesses only the sites the other never reaches.
const pairSource = ['export const twice = (n: number): number => (n > 0 ? n * 2 : 0)', '', 'export const half = (n: number): number => (n > 0 ? n / 2 : 0)', ''].join('\n')
const pairTestSource = ["import { expect, it } from 'vite-plus/test'", "import { half, twice } from './p.ts'", '', "it('doubles', () => expect(twice(2)).toBe(4))", '', "it('halves', () => expect(half(4)).toBe(2))", ''].join('\n')

// A handler a test body installs and another test calls: the caller's reruns run the test body's closure.
const slotSource = ['let handler = (b: boolean): number => (b ? 0 : 0)', 'export const install = (next: (b: boolean) => number): void => {', '  handler = next', '}', 'export const run = (x: number): number => handler(x > 0)', ''].join('\n')
const slotTestSource = [
  "import { expect, it } from 'vite-plus/test'",
  "import { install, run } from './s.ts'",
  '',
  "it('installs', () => {",
  '  install((b: boolean): number => (b ? 1 : 1))',
  '  expect(1).toBe(1)',
  '})',
  '',
  "it('runs', () => expect(run(0)).toBe(1))",
  '',
].join('\n')

describe('All Verdict Basis Parity Tests', { timeout: 300_000 }, () => {
  it('judges a changed handler whose former unit key matched an unchanged function in another file', () => {
    const project = projectOf()
    project.write('vite.config.ts', configSource.replace('entries: []', "entries: ['src/*.ts']"))
    const handler = "let handler: (n: number) => number\nconst server = { tool(_name: string, f: (n: number) => number) { handler = f } }\nserver.tool('b.ts#f', (n: number) => n ** 1)\nexport const run = (n: number) => handler(n)\n"
    project.write('src/a.ts', handler)
    project.write('src/a.ts#tool:b.ts', 'export const f = (arg: number) => arg + 17\n')
    project.write('src/thing.ts', 'export const result = (n: number): number => n > 0 ? 1 : 0\n')
    project.write('src/index.test.ts', "import { expect, it } from 'vite-plus/test'\nimport { run } from './a.ts'\nimport { result } from './thing.ts'\nit('result', () => expect(run(result(42))).toBe(1))\n")
    const statuses = (judged: Judged): string[] => [...judged.values()].filter(({ site }) => site?.file === 'src/thing.ts').map(({ status }) => status)
    const before = statuses(project.record())
    project.write('src/a.ts', handler.replace('n ** 1', 'n ** 0'))
    const warm = statuses(project.record())
    rmSync(join(project.folder, '.crush'), { recursive: true, force: true })
    const fresh = statuses(project.record())
    project.remove()

    expect(before.filter((status) => status === 'caught')).toHaveLength(5)
    expect(fresh.filter((status) => status === 'caught')).toEqual([])
    expect(warm).toEqual(fresh)
  })
  it('judges again a verdict whose test file loaded a project file crush does not instrument, once that file changes', () => {
    const files = { 'src/c.ts': limitSource, 'src/fixtures/l.ts': 'export const L = 5\n', 'src/c.test.ts': limitTestOf("import { L } from './fixtures/l.ts'\nit('t', () => {\n  setLimit(L)\n  expect(over(5)).toBe(false)\n})") }
    expect(agreesWithFresh(files, 'src/fixtures/l.ts', '5', '9')).toBe(true)
  })

  it('judges again a verdict when a test that ran before its witness sets a different limit', () => {
    const files = { 'src/c.ts': limitSource, 'src/c.test.ts': limitTestOf("it('a', () => {\n  setLimit(5)\n  expect(1).toBe(1)\n})\nit('b', () => expect(over(5)).toBe(false))") }
    expect(agreesWithFresh(files, 'src/c.test.ts', 'setLimit(5)', 'setLimit(9)')).toBe(true)
  })

  it('judges again a verdict a forced run of load-time code gave once a function only that mutated run entered changes', () => {
    const source = ['const fallback = (): number => 1', 'const pick = (n: number): number => (n > 0 ? 1 : fallback())', 'export const v = pick([1].length)', ''].join('\n')
    const files = { 'src/l.ts': source, 'src/l.test.ts': ["import { expect, it } from 'vite-plus/test'", "import { v } from './l.ts'", '', "it('loads one', () => expect(v).toBe(1))", ''].join('\n') }
    expect(agreesWithFresh(files, 'src/l.ts', '(): number => 1', '(): number => 2')).toBe(true)
  })

  it('judges again a verdict when a hook its witness ran sets a different limit', () => {
    const files = { 'src/c.ts': limitSource, 'src/c.test.ts': limitTestOf("beforeEach(() => setLimit(5))\nit('t', () => expect(over(5)).toBe(false))") }
    expect(agreesWithFresh(files, 'src/c.test.ts', 'setLimit(5)', 'setLimit(9)')).toBe(true)
  })
})

describe('All Verdict Basis Witness Tests', { timeout: 300_000 }, () => {
  it('keeps every verdict when a test of its file that never ran changes', () => {
    const project = projectOf()
    const source = `${pairTestSource}\nit.skip('waits', () => expect(half(8)).toBe(4))\n`
    project.write('src/p.ts', pairSource)
    project.write('src/p.test.ts', source)
    project.record()
    project.write('src/p.test.ts', source.replace('half(8)).toBe(4)', 'half(6)).toBe(3)'))
    const judged = project.record()
    project.remove()
    const reused = [...judged.values()].map(({ reused: each }) => each)
    expect([reused.length > 0, reused.every(Boolean)]).toEqual([true, true])
  })

  it('judges again the verdicts of one test when a test that ran before it changes, since it could leave state behind', () => {
    const project = projectOf()
    project.write('src/p.ts', pairSource)
    project.write('src/p.test.ts', pairTestSource)
    project.record()
    project.write('src/p.test.ts', pairTestSource.replace('twice(2)).toBe(4)', 'twice(3)).toBe(6)'))
    const judged = project.record()
    project.remove()
    const reusedOf = (owner: string): boolean[] => [...judged.values()].filter(({ site, status }) => site?.owner === owner && status !== 'unreached').map(({ reused }) => reused)
    expect([reusedOf('half').length > 0, reusedOf('half').some(Boolean)]).toEqual([true, false])
  })

  it('judges again a verdict whose witness ran a closure another test body made, once that test changes', () => {
    const project = projectOf()
    project.write('src/s.ts', slotSource)
    project.write('src/s.test.ts', slotTestSource)
    project.record()
    project.write('src/s.test.ts', slotTestSource.replace('b ? 1 : 1', 'b ? 2 : 1'))
    const kept = project.record()
    rmSync(join(project.folder, '.crush'), { recursive: true, force: true })
    const fresh = project.record()
    project.remove()
    const statuses = [...fresh].filter(([, { site }]) => site?.code.includes('x > 0') || site?.replacement.includes('x > 0')).map(([key, { status }]) => [kept.get(key)?.status, status])
    expect([statuses.length > 0, statuses.every(([left, right]) => left === right)]).toEqual([true, true])
  })
})

describe('All Verdict Basis Closure Tests', { timeout: 300_000 }, () => {
  it('reuses a catch by the step limit on an unchanged record, since the limit is set by ticks the basis holds', () => {
    const project = projectOf()
    project.write('src/c.ts', counterSource)
    project.write('src/c.test.ts', counterTestSource)
    const before = verdictOf(project.record(), 'i++', 'i--')
    const after = verdictOf(project.record(), 'i++', 'i--')
    project.remove()
    expect([before?.status, after?.status, after?.reused]).toEqual(['caught', 'caught', true])
  })

  it('judges again a verdict whose rerun called a closure an earlier test installed, once the function that made it changes', () => {
    const project = projectOf()
    project.write('src/h.ts', handlerSource)
    project.write('src/h.test.ts', handlerTestSource)
    project.record()
    project.write('src/h.ts', handlerSource.replace('b ? 1 : 1', 'b ? 2 : 1'))
    const kept = project.record()
    rmSync(join(project.folder, '.crush'), { recursive: true, force: true })
    const fresh = project.record()
    project.remove()
    const statuses = [...fresh].filter(([, { site }]) => site?.code.includes('x > 0') || site?.replacement.includes('x > 0')).map(([key, { status }]) => [kept.get(key)?.status, status])
    expect([statuses.length > 0, statuses.every(([left, right]) => left === right)]).toEqual([true, true])
  })

  it('judges again a verdict whose rerun called a function made as its source loaded, once the maker changes', () => {
    const project = projectOf()
    project.write('src/m.ts', makerSource)
    project.write('src/m.test.ts', makerTestSource)
    const before = verdictOf(project.record(), 'x > 0', 'x >= 0')
    project.write('src/m.ts', makerSource.replace('const k = 1', 'const k = 0'))
    const after = verdictOf(project.record(), 'x > 0', 'x >= 0')
    project.remove()
    expect([before?.status, after?.status, after?.reused]).toEqual(['caught', 'survived', false])
  })
})

// Each step records the project through every phase, each its own Vitest run.
describe('All Verdict Basis Tests', { timeout: 300_000 }, () => {
  const project = projectOf()
  const { write } = project
  const record = (): Judged => {
    last = project.record()
    return last
  }
  let last: Judged = new Map()
  // Whether each site still planned whose verdict the run before read the unit was judged again, as an edit to a site's own code gives it a new key.
  const rejudgedReading = (before: Judged, judged: Judged, unit: string): boolean[] => [...before].filter(([key, { reads }]) => reads.includes(unit) && judged.has(key)).map(([key]) => judged.get(key)?.reused === false)
  // Whether the record supplied each verdict of a site in one function.
  const reusedIn = (judged: Judged, owner: string): boolean[] => [...judged.values()].filter(({ site }) => site?.owner === owner).map(({ reused }) => reused)
  // The verdict of the mutant dividing where price multiplies, which only a rate other than 1 tells apart.
  const divisionOf = (judged: Judged): Verdict | undefined => [...judged.values()].find(({ site }) => site?.replacement === '(n / rate(n))')

  beforeAll(() => {
    write('src/rate.ts', rateSource)
    write('src/price.ts', priceSource)
    write('src/price.test.ts', testSource)
  })

  afterAll(() => {
    project.remove()
  })

  it('judges every verdict on a first record', () => {
    const judged = record()
    expect([reusedIn(judged, 'rate').length > 0, reusedIn(judged, 'price').length > 0, [...judged.values()].some(({ reused }) => reused), divisionOf(judged)?.status]).toEqual([true, true, false, 'survived'])
  })

  it('keeps every verdict whose reruns never entered the function an edit changed in a loaded source', () => {
    write('src/rate.ts', rateSource.replace('  if (n > 0) return n', '  // probe\n  if (n > 0) return n'))
    const judged = record()
    expect([...reusedIn(judged, 'rate'), ...reusedIn(judged, 'price')].every(Boolean)).toBe(true)
  })

  it('judges again every verdict whose reruns ran into the edited function through another source, turning the one the edit decides', () => {
    const before = last
    write('src/rate.ts', rateSource.replace('n > 100', 'n > 10'))
    const judged = record()
    const rejudged = rejudgedReading(before, judged, '["src/rate.ts","rate"]')
    expect([rejudged.length > 0 && rejudged.every(Boolean), divisionOf(judged)?.status]).toEqual([true, 'caught'])
  })

  it('keeps every verdict of a function no test runs when another function of its source changes', () => {
    const before = last
    write('src/rate.ts', rateSource.replace('n > 100', 'n > 10').replace('  return 1', '  // probe\n  return 1'))
    const judged = record()
    const rejudged = rejudgedReading(before, judged, '["src/rate.ts","rate"]')
    expect([rejudged.length > 0 && rejudged.every(Boolean), reusedIn(judged, 'spare').every(Boolean)]).toEqual([true, true])
  })

  it('judges again every verdict a test reached when the top level of a loaded source changes, keeping those no test reached', () => {
    write('src/rate.ts', `${rateSource.replace('n > 100', 'n > 10')}\nexport const limit = 10\n`)
    const judged = record()
    const reusedBy = (isReached: boolean): boolean[] => [...judged.values()].filter(({ status }) => (status !== 'unreached') === isReached).map(({ reused }) => reused)
    expect([reusedBy(true).some(Boolean), reusedBy(false).every(Boolean)]).toEqual([false, true])
  })
})
