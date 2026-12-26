import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, assert, describe, expect, it } from 'vite-plus/test'
import { getExportCalls } from '../../record/edges/calls.db.ts'
import { getCandidates } from '../../record/edges/merge.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { getPlan } from '../../record/edges/plan.db.ts'
import { currentRecordOf, type PlannedSite, plannedSitesOf, readCurrentOf } from '../../record/edges/record.testing.ts'
import { getVerified } from '../../record/edges/verified.db.ts'
import { hashOf } from '../../record/record.operations.ts'
import { pointKeyOf, stalePartsOf } from '../judge.operations.ts'
import { recordPathOf, refusedMarkerOf } from './vitest.ts'
import type { ForkPlugin } from '../../forks/forks.schema.ts'

type Verdict = ReturnType<typeof getJudged>[number]['verdicts'][number]

const verdictsMatching = (root: string, matches: (site: PlannedSite) => boolean): Verdict[] => {
  return readCurrentOf(recordPathOf(root), (record) => {
    const [run] = getJudged(record, { withHits: false })
    const sites = plannedSitesOf(record)
    return (run?.verdicts ?? []).filter(({ key }) => {
      const site = sites.get(key)
      return site !== undefined && matches(site)
    })
  })
}

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

const crushRoot = join(import.meta.dirname, '../../..')
const roots: string[] = []

// The one source a recorded project holds unless a test names its own.
const signLines = ["export const sign = (n: number): string => (n > 0 ? 'positive' : 'other')", '']

// A record stopped after `recordMs`, so one that never finishes fails its test rather than hanging the suite, and its printed output may run to megabytes.
const recordMs = 90_000
const outputBytes = 64 * 1024 * 1024

// Records the project at `root` with the fork plugins and any other command project settings given, rewriting its config, with what the run printed and whether it finished.
const recordAt = (root: string, forks: readonly ForkPlugin[], settings: object = {}): { root: string; output: string; isFinished: boolean } => {
  const config = [
    "import { defineConfig } from 'vite-plus'",
    `import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.ts'))}`,
    '',
    // The judge run asks the completion reporter for its timing line, which tests read reruns from.
    `const timed = [[${JSON.stringify(join(import.meta.dirname, 'completion.reporter.ts'))}, { timings: true }]]`,
    `export default defineConfig(({ mode }) => ({ test: { reporters: mode === 'judge' ? timed : ['default'], projects: [judgeProject, questionsProject, recordProject].map((factory) => factory({ root: import.meta.dirname, include: ['src/**/*.test.ts'], entries: [], forks: ${JSON.stringify(forks)}, ...${JSON.stringify(settings)} })) } }))`,
    '',
  ]
  writeFileSync(join(root, 'vite.config.ts'), config.join('\n'))
  const runs = ['judge', 'questions'].map((project) => {
    return spawnSync('vp', ['test', '--run', '--mode', project, '--project', project], { cwd: root, encoding: 'utf8', timeout: recordMs, maxBuffer: outputBytes })
  })
  return {
    root,
    output: runs.map(({ stdout, stderr }) => stdout + stderr).join('\n'),
    isFinished: runs.every(({ signal, error }) => signal === null && !error),
  }
}

// A project of one source and one test file, recorded by crush in one Vitest run, with what the run printed and whether it finished.
const recordedOf = (
  testLines: string[],
  sourceLines = signLines,
  otherSources: readonly (string | readonly [string, string])[] = [],
  forks: readonly ForkPlugin[] = [],
  settings: object = {},
  testPath = 'src/sign.test.ts',
): { root: string; output: string; isFinished: boolean } => {
  const root = mkdtempSync(join(tmpdir(), 'crush-record-'))
  roots.push(root)
  mkdirSync(join(root, 'src'))
  symlinkSync(join(crushRoot, 'node_modules'), join(root, 'node_modules'))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'recorded', private: true, type: 'module' }))
  writeFileSync(join(root, 'src/sign.ts'), sourceLines.join('\n'))
  const testFile = join(root, testPath)
  mkdirSync(dirname(testFile), { recursive: true })
  writeFileSync(testFile, testLines.join('\n'))
  for (const source of otherSources) {
    const [path, text] = typeof source === 'string' ? [source, 'export const other = 1\n'] : source
    writeFileSync(join(root, path), text)
  }
  return recordAt(root, forks, settings)
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

describe('command projects', () => {
  it('restores a folded mutant question when the missing fork side is justified', () => {
    const id = 'side|src/sign.ts|sign|0|n > 0'
    const reason = 'Only positive numbers can enter this fixture.'
    const testsWith = (basis: string): string[] => [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      `describe('sign', { meta: { justifies: [${JSON.stringify({ id, basis, reason })}] } }, () => {`,
      "  it('signs a positive', () => expect(sign(1)).toBe('positive'))",
      '})',
    ]
    const { root, output } = recordedOf(testsWith('0'.repeat(64)))
    const mutant = 'Can any input tell `n > 0` from `(n >= 0)`'
    const dead = "Can any input run `'other'`"
    const basis = output.match(/id: side\|src\/sign\.ts\|sign\|0\|n > 0\n\s+basis: ([a-f0-9]{64})/)?.[1]
    assert(basis, output)
    expect(output).not.toContain(mutant)
    expect(output).not.toContain(dead)

    writeFileSync(join(root, 'src/sign.test.ts'), testsWith(basis).join('\n'))
    const accepted = recordAt(root, []).output

    expect(accepted).toContain(`reason: ${reason}`)
    expect(accepted).toContain(mutant)
    expect(accepted).toContain(dead)
  }, 240_000)

  it('judges loop-once only for a loop a passing baseline repeated', () => {
    const source = [
      'export function first() { for (const k in { a: 1, b: 2 }) { try { continue } finally { return k } } }',
      'export function many() { const __r = 1; let sum = __r; for (const n of [1, 2]) sum += n; return sum }',
      'export function counted(__r: number) { let sum = __r; for (let i = 1; i < 3; i++) sum += i; return sum }',
    ]
    const tests = [
      "import { expect, it } from 'vite-plus/test'",
      "import { counted, first, many } from './sign.ts'",
      "it('keeps the first key', () => expect(first()).toBe('a'))",
      "it('keeps the iterable total', () => expect(many()).toBe(4))",
      "it('keeps the counted total', () => expect(counted(2)).toBe(5))",
    ]
    const { root, output } = recordedOf(tests, source)
    const once = verdictsMatching(root, ({ kind }) => kind === 'loop-once')
    expect(once.map(({ status }) => status).toSorted()).toEqual(['caught', 'caught', 'unreached'])
    expect(output).not.toContain('more than once in')
  }, 120_000)

  it('asks to record a newly discovered test in the existing report', () => {
    const lines = ["import { it } from 'vite-plus/test'", "it('runs', () => {})"]
    const { root } = recordedOf(lines)
    mkdirSync(join(root, 'src/.fixtures'))
    writeFileSync(join(root, 'src/.fixtures/new.test.ts'), lines.join('\n'))
    const { stdout, stderr } = spawnSync('vp', ['test', '--run', '--project', 'questions'], { cwd: root, encoding: 'utf8', timeout: recordMs, maxBuffer: outputBytes })
    expect(`${stdout}${stderr}`).toContain("src/.fixtures/new.test.ts: unrecorded src/.fixtures/new.test.ts. Run `vp run record:related './src/.fixtures/new.test.ts'`.")
    const recorded = spawnSync('vp', ['test', '--run', '--project', 'record'], { cwd: root, encoding: 'utf8', timeout: recordMs, maxBuffer: outputBytes })
    expect(recorded.status, recorded.stdout + recorded.stderr).toBe(0)
    const parts = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    const hidden = parts.find(({ file }) => file === 'src/.fixtures/new.test.ts')
    expect(hidden?.tests.map(({ passed }) => passed)).toEqual([true])
  }, 240_000)

  it('retains display ordinals for matching suite labels and excludes skipped registrations', () => {
    const testLines = [
      "import { describe, it } from 'vite-plus/test'",
      "describe('a > b', () => it('works', () => {}))",
      "describe('a', () => describe('b', () => it('works', () => {})))",
      "it.skip('skipped twin', () => {})",
      "it('skipped twin', () => {})",
    ]
    const { root } = recordedOf(testLines)
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(run?.tests.map(({ name }) => [name?.groups, name?.title, name?.occurrence])).toEqual([
      [['a > b'], 'works', undefined],
      [['a', 'b'], 'works', 1],
      [[], 'skipped twin', undefined],
    ])
  }, 120_000)
  it('records repeated titles separately from a literal title with a number suffix', () => {
    const testLines = ["import { describe, it } from 'vite-plus/test'", "describe('suite > nested', () => {", "  it('case', () => {})", "  it('case', () => {})", "  it('case #2', () => {})", "  it('value::first > last', () => {})", '})']
    const { root } = recordedOf(testLines)
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    const tests = run?.tests ?? []

    expect(new Set(tests.map(({ key }) => key)).size).toBe(4)
    expect(tests.map(({ name }) => [name?.groups, name?.title, name?.occurrence])).toEqual([
      [['suite > nested'], 'case', undefined],
      [['suite > nested'], 'case', 1],
      [['suite > nested'], 'case #2', undefined],
      [['suite > nested'], 'value::first > last', undefined],
    ])
  }, 120_000)

  it('reports the before and after lengths when a collapse adds characters', () => {
    const sourceLines = ['export const last = (items: number[]): number => {', '  let value = 0', '  for (const item of items) {', '    value = item', '  }', '  return value', '}', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { last } from './sign.ts'", '', "it('returns the last item', () => {", '  expect(last([3, 3])).toBe(3)', '})', '']

    const { output } = recordedOf(testLines, sourceLines)

    expect(output).toContain('135 characters become 145')
  }, 120_000)

  it('does not show a verified collapse after the source has changed', () => {
    const source = ['const k = Math.abs(-2)', 'export const rate = (n: number) => n > 10 ? k + n : k', '']
    const tests = ["import { expect, it } from 'vite-plus/test'", "import { rate } from './sign.ts'", "it('checks both branches', () => { expect(rate(0)).toBe(2); expect(rate(11)).toBe(13) })"]
    const { root, isFinished } = recordedOf(tests, source, [], [], { steps: false, entries: ['src/sign.ts'] })
    expect(isFinished).toBe(true)
    const questionsAt = (): string => {
      const { stdout, stderr, error } = spawnSync('vp', ['test', '--run', '--project', 'questions', '--reporter', 'verbose'], {
        cwd: root,
        encoding: 'utf8',
        timeout: recordMs,
      })
      expect(error).toBeUndefined()
      return stdout + stderr
    }
    const before = questionsAt()
    expect(before).toContain('verified against every test')
    writeFileSync(join(root, 'src/sign.ts'), source.join('\n').replace('Math.abs(-2)', 'Math.abs(-9)'))

    const questions = questionsAt()
    expect(questions).toContain('src/sign.ts')
    expect(questions).not.toContain('verified against every test')
    expect(questions).not.toContain('Math.abs(-9)')
  }, 120_000)

  it('keeps internal justification markers off public metadata and arrays', () => {
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "const signed = describe('sign', { meta: { justifies: [] } }, () => {",
      "  it('sees only declared metadata', ({ task }) => {",
      "    expect(Reflect.ownKeys(task.meta)).toEqual(['justifies'])",
      "    expect(Reflect.ownKeys(task.meta.justifies ?? [])).toEqual(['length'])",
      '    expect(saved).toBe(task.suite?.meta.justifies)',
      '    expect(structuredClone(saved)).toEqual([])',
      '  })',
      '})',
      'const saved = signed.suite?.meta.justifies',
    ]
    const { root } = recordedOf(lines)
    const runs = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(runs.flatMap(({ tests }) => tests.map(({ passed }) => passed))).toEqual([true])
  }, 120_000)

  it('reopens a justification moved across files whose diagnostic titles collide', () => {
    const id = 'call|src/sign.ts|sign|0|sign'
    const reason = 'Kept.'
    const fileOf = (title: string, entry: string): string => `import { describe, it } from 'vite-plus/test'\ndescribe(${JSON.stringify(title)}, { meta: { justifies: [${entry}] } }, () => it(${JSON.stringify(title)}, () => {}))`
    const entryOf = (basis: string): string => JSON.stringify({ id, basis, reason })
    const { root } = recordedOf(["import { it } from 'vite-plus/test'", "it('runs', () => {})"])
    const first = join(root, 'src/a.test.ts')
    const second = join(root, 'src/a.test.ts::b.test.ts')
    writeFileSync(first, fileOf('b.test.ts::f', entryOf('0'.repeat(64))))
    writeFileSync(second, fileOf('f', ''))
    const seeded = recordAt(root, []).output
    // Matches the basis printed for the call question.
    const basis = seeded.match(/id: call\|src\/sign\.ts\|sign\|0\|sign\n\s+basis: ([a-f0-9]{64})/)?.[1]
    assert(basis, seeded)
    const entry = entryOf(basis)
    writeFileSync(first, fileOf('b.test.ts::f', entry))
    expect(recordAt(root, []).output).toContain(`reason: ${reason}`)
    writeFileSync(first, fileOf('b.test.ts::f', ''))
    writeFileSync(second, fileOf('f', entry))
    expect(recordAt(root, []).output).toContain(`justified as "${reason}", but its basis changed since`)
  }, 240_000)

  it('marks a justification without reading unrelated metadata getters', () => {
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      'let limit = 1',
      "describe('sign', { meta: { justifies: [], get limit() { return limit } } }, () => {",
      "  it('reads the live limit', ({ task }) => expect(Reflect.get(task.suite?.meta ?? {}, 'limit')).toBe(2))",
      '})',
      'limit = 2',
    ]
    const { root } = recordedOf(lines)
    const runs = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(runs.flatMap(({ tests }) => tests.map(({ passed }) => passed))).toEqual([true])
  }, 120_000)

  it('reopens an accepted justification moved between existing arrays', () => {
    const id = 'call|src/sign.ts|sign|0|sign'
    const reason = 'Kept.'
    const linesOf = (first: string, second: string): string[] => [
      "import { describe, it } from 'vite-plus/test'",
      `describe('sign', { meta: { justifies: [${first}] } }, () => it('runs', () => {}))`,
      `describe('other', { meta: { justifies: [${second}] } }, () => it('runs', () => {}))`,
    ]
    const entryOf = (basis: string): string => JSON.stringify({ id, basis, reason })
    const { root, output } = recordedOf(linesOf(entryOf('0'.repeat(64)), ''))
    // Matches the basis printed for the call question.
    const basis = output.match(/id: call\|src\/sign\.ts\|sign\|0\|sign\n\s+basis: ([a-f0-9]{64})/)?.[1]
    assert(basis, output)
    const testFile = join(root, 'src/sign.test.ts')
    const entry = entryOf(basis)
    writeFileSync(testFile, linesOf(entry, '').join('\n'))
    const accepted = recordAt(root, []).output
    expect(accepted).toContain(`reason: ${reason}`)
    writeFileSync(testFile, linesOf('', entry).join('\n'))
    const moved = recordAt(root, []).output
    expect(moved).toContain(`justified as "${reason}", but its basis changed since`)
    const otherEntry = JSON.stringify({ id: 'call|src/sign.ts|other|0|other', basis: '0'.repeat(64), reason: 'Other.' })
    writeFileSync(testFile, linesOf(`${otherEntry},${entry}`, '').join('\n'))
    const shifted = recordAt(root, []).output
    expect(shifted).toContain(`justified as "${reason}", but its basis changed since`)
  }, 240_000)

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

  it('never lets an unsteady test judge a site, since its work differs between runs', () => {
    // Arrange
    const tests = [
      "import { expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      'let calls = 0',
      "it('varies', () => {",
      '  calls += 1',
      '  for (let index = 0; index < calls; index += 1) expect(sign(1)).toBeTruthy()',
      '})',
      '',
    ]

    // Act
    const { root } = recordedOf(tests)

    // Assert
    const verdicts = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false })).flatMap(({ verdicts: judged }) => judged)
    expect({ isJudged: verdicts.length > 0, judges: verdicts.filter(({ catcher, backup }) => [catcher, backup].some((key) => key?.includes('varies'))).length }).toEqual({ isJudged: true, judges: 0 })
  }, 240_000)

  it('asks no no-split question of a loop test a call takes both ways', () => {
    // Arrange
    const source = ['export const count = (items: number[]): number => {', '  let total = 0', '  for (const item of items) total += item', '  while (total > 100) total -= 100', '  return total', '}', '']
    const tests = ["import { expect, it } from 'vite-plus/test'", "import { count } from './sign.ts'", "it('counts', () => expect(count([60, 70])).toBe(30))", '']

    // Act
    const { output } = recordedOf(tests, source)

    // Assert
    expect(output).not.toContain('no-split|')
  }, 240_000)

  it('reports a stale justification apart from new questions', () => {
    // Arrange
    const entry = JSON.stringify({ id: 'call|src/sign.ts|sign|0|sign', basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('sign', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`]

    // Act
    const { output } = recordedOf(lines)

    // Assert
    expect(output).toContain('justified as "Kept.", but its basis changed since: answer it, or set its basis to refresh once the reason still holds')
  }, 240_000)

  it('writes the current basis in place of a refresh basis and accepts the entry', () => {
    // Arrange
    const reason = 'Kept.'
    const entry = JSON.stringify({ id: 'call|src/sign.ts|sign|0|sign', basis: 'refresh', reason })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('sign', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`]
    const { root } = recordedOf(lines)

    // Act
    const after = recordAt(root, []).output

    // Assert
    const written = readFileSync(join(root, 'src/sign.test.ts'), 'utf8')
    expect({ isRefreshed: !written.includes('"refresh"'), isAccepted: after.includes(`reason: ${reason}`) }).toEqual({ isRefreshed: true, isAccepted: true })
  }, 240_000)

  it('rejudges when a literal justification moves to a different suite', () => {
    const entry = JSON.stringify({ id: 'tell|src/sign.ts|rate|0|n > 10', basis: '0'.repeat(64), reason: '1' })
    const linesOf = (first: string, second: string): string[] => [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './sign.ts'",
      `describe('rate', ${first}() => {`,
      "  it('checks the limit', ({ task }) => expect(rate(10)).toBeLessThanOrEqual(Number(task.suite?.meta.justifies?.[0]?.reason ?? 2)))",
      '})',
      `describe('rate', ${second}() => it('runs', () => {}))`,
    ]
    const options = `{ meta: { justifies: [${entry}] } }, `
    const { root } = recordedOf(linesOf(options, ''), ['export const rate = (n: number): number => (n > 10 ? 2 : 1)'])
    const boundaryOf = (): Verdict | undefined => {
      return readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
        .flatMap(({ verdicts }) => verdicts)
        .find(({ key }) => key === JSON.stringify(['EqualityOperator', 'src/sign.ts', 'rate', 'n > 10', 'n >= 10', 0]))
    }
    const before = boundaryOf()
    writeFileSync(join(root, 'src/sign.test.ts'), linesOf('', options).join('\n'))
    recordAt(root, [])
    const after = boundaryOf()
    expect([before?.status, after?.status, after?.isReused]).toEqual(['caught', 'survived', false])
  }, 240_000)

  it('checks held crushes again when a witness reads a changed reason', () => {
    const entry = JSON.stringify({ id: 'tell|src/sign.ts|left|0|on', basis: '0'.repeat(64), reason: '0' })
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { sum } from './sign.ts'",
      `describe('sum', { meta: { justifies: [${entry}] } }, () => {`,
      "  it('meets the limit', ({ task }) => expect(sum).toBeGreaterThan(Number(task.suite?.meta.justifies?.[0]?.reason)))",
      '})',
    ]
    const source = ['const left = (on: boolean) => on ? 1 : 0', 'const right = (on: boolean) => on ? 1 : 0', 'export const sum = left(true) + right(true)']
    const { root } = recordedOf(lines, source)
    const candidatesOf = (): number => readCurrentOf(recordPathOf(root), getCandidates).length
    const before = candidatesOf()
    writeFileSync(join(root, 'src/sign.test.ts'), lines.join('\n').replace('"reason":"0"', '"reason":"-1"'))
    recordAt(root, [])
    expect([before, candidatesOf()]).toEqual([2, 2])
  }, 240_000)

  it('reuses on an unchanged record the verdicts of tests that never read their suite justification', () => {
    const entry = JSON.stringify({ id: 'tell|src/sign.ts|rate|0|n > 10', basis: '0'.repeat(64), reason: '1' })
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './sign.ts'",
      `describe('rate', { meta: { justifies: [${entry}] } }, () => {`,
      "  it('checks the limit', () => expect(rate(11)).toBe(2))",
      '})',
    ]
    const { root } = recordedOf(lines, ['export const rate = (n: number): number => (n > 10 ? 2 : 1)'])
    recordAt(root, [])
    const reused = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
      .flatMap(({ verdicts }) => verdicts)
      .filter(({ status }) => status !== 'unreached')
      .map(({ isReused }) => isReused)
    expect([reused.length > 0, reused.every(Boolean)]).toEqual([true, true])
  }, 240_000)

  it('rejudges when a witness reads a changed literal justification', () => {
    const entry = JSON.stringify({ id: 'tell|src/sign.ts|rate|0|n > 10', basis: '0'.repeat(64), reason: '1' })
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './sign.ts'",
      `describe('rate', { meta: { justifies: [${entry}] } }, () => {`,
      "  it('checks the limit', ({ task }) => expect(rate(10)).toBeLessThanOrEqual(Number(task.suite?.meta.justifies?.[0]?.reason)))",
      '})',
    ]
    const { root } = recordedOf(lines, ['export const rate = (n: number): number => (n > 10 ? 2 : 1)'])
    const boundaryOf = (): Verdict | undefined => {
      return readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
        .flatMap(({ verdicts }) => verdicts)
        .find(({ key }) => key === JSON.stringify(['EqualityOperator', 'src/sign.ts', 'rate', 'n > 10', 'n >= 10', 0]))
    }
    const before = boundaryOf()
    writeFileSync(join(root, 'src/sign.test.ts'), lines.join('\n').replace('"reason":"1"', '"reason":"2"'))
    recordAt(root, [])
    const after = boundaryOf()
    expect([before?.status, after?.status, after?.isReused]).toEqual(['caught', 'survived', false])
  }, 240_000)

  it.each([
    ['reads only how many justifications there are', '({ task }) => expect(rate(10)).toBeLessThanOrEqual(listOf(task.suite).length)'],
    ['reads a justification that is not there yet', '({ task }) => expect(rate(10)).toBeLessThanOrEqual(listOf(task.suite)[1] ? 2 : 1)'],
    ['reads a justification only while a change is forced', "({ task }) => { const given = rate(10); if (given === 2) expect(listOf(task.suite)[0].reason).toBe('2') }"],
    ['reads the reason in a list saved as the file loads', '() => expect(rate(10)).toBeLessThanOrEqual(Number(saved[0].reason))'],
    ['reads the length of a list its own code names and saves as the file loads', '() => expect(rate(10)).toBeLessThanOrEqual(named.length)', 'const named = rated.suite.meta.justifies'],
    ["reads the length of a list saved from its suite's metadata as the file loads", '() => expect(rate(10)).toBeLessThanOrEqual(held.length)', 'const held = Object.values(rated.suite.meta)[0]'],
    ['starts to read an entry added to an empty list', "() => expect(rate(10)).toBeLessThanOrEqual(Number(saved.at(-1)?.reason ?? '1'))", '', true],
    ['starts to read an added entry before a test that read the list already', "() => expect(rate(10)).toBeLessThanOrEqual(Number(saved.at(-1)?.reason ?? '1'))", "it('looks', () => expect(listOf(rated.suite)).toBeDefined())", true],
  ])('rejudges when a witness %s', { timeout: 240_000 }, (_, body, naming = '', isEmptyFirst = false) => {
    const entryOf = (code: string, reason: string): string => JSON.stringify({ id: `tell|src/sign.ts|rate|0|${code}`, basis: '0'.repeat(64), reason })
    const linesOf = (...entries: string[]): string[] => [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { listOf, rate } from './sign.ts'",
      `const rated = describe('rate', { meta: { justifies: [${entries.join(', ')}] } }, () => {`,
      `  it('checks the limit', ${body})`,
      '})',
      'const saved = listOf(rated.suite)',
      naming,
    ]
    // The helper that reaches the list sits in a file of its own, so the test file itself names nothing of it.
    const source = ['export const rate = (n: number): number => (n > 10 ? 2 : 1)', 'export const listOf = (suite: { meta: object }): { reason: string }[] => Object.values(suite.meta)[0]']
    const { root } = recordedOf(linesOf(...(isEmptyFirst ? [] : [entryOf('n > 10', '1')])), source)
    const boundaryOf = (): Verdict | undefined => {
      return readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
        .flatMap(({ verdicts }) => verdicts)
        .find(({ key }) => key === JSON.stringify(['EqualityOperator', 'src/sign.ts', 'rate', 'n > 10', 'n >= 10', 0]))
    }
    const before = boundaryOf()
    writeFileSync(join(root, 'src/sign.test.ts'), linesOf(entryOf('n > 10', '2'), entryOf('2', '2')).join('\n'))
    recordAt(root, [])
    const after = boundaryOf()
    expect([before?.status, after?.status, after?.isReused]).toEqual(['caught', 'survived', false])
  })

  it('collects a parent justification once when child suites inherit it', () => {
    const id = 'crush|src/sign.ts|sign|0|gone'
    const entry = JSON.stringify({ id, basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('sign', { meta: { justifies: [${entry}] } }, () => {`, "  describe('child', () => it('runs', () => {}))", '})']
    const { output } = recordedOf(lines)
    expect(output).toContain(`a justification of ${id} names no question crush asks`)
  }, 120_000)

  it('refuses an indirect child override of a literal parent justification', () => {
    const entry = JSON.stringify({ id: 'crush|src/sign.ts|sign|0|gone', basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = [
      "import { describe, it } from 'vite-plus/test'",
      `const entries = [${entry}]`,
      `describe('sign', { meta: { justifies: [${entry}] } }, () => {`,
      "  describe('child', { meta: { justifies: entries } }, () => it('runs', () => {}))",
      '})',
    ]
    const { output } = recordedOf(lines)
    expect(output).toContain('src/sign.test.ts::sign > child must declare meta.justifies as an inline literal array')
  }, 120_000)

  it('rejudges a caught mutant when an ordinary object changes the witness input', () => {
    const lines = [
      "import { expect, it } from 'vite-plus/test'",
      "import { rate } from './sign.ts'",
      'const fixture = { meta: { justifies: 1 } }',
      "it('checks the limit', () => expect(rate(10)).toBeLessThanOrEqual(fixture.meta.justifies))",
    ]
    const { root } = recordedOf(lines, ['export const rate = (n: number): number => (n > 10 ? 2 : 1)'])
    const boundaryOf = (): Verdict | undefined => {
      const runs = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
      return runs.flatMap(({ verdicts }) => verdicts).find(({ key }) => key === JSON.stringify(['EqualityOperator', 'src/sign.ts', 'rate', 'n > 10', 'n >= 10', 0]))
    }

    const before = boundaryOf()
    writeFileSync(join(root, 'src/sign.test.ts'), lines.join('\n').replace('justifies: 1', 'justifies: 2'))
    recordAt(root, [])
    const after = boundaryOf()
    expect([before?.status, after?.status, after?.isReused]).toEqual(['caught', 'survived', false])
  }, 240_000)

  it('refuses a justification array supplied through a local constant', () => {
    const entry = JSON.stringify({ id: 'call|src/sign.ts|sign|0|sign', basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `const entries = [${entry}]`, "describe('sign', { meta: { justifies: entries } }, () => it('runs', () => {}))"]
    const { output } = recordedOf(lines)
    expect(output).toContain('src/sign.test.ts::sign must declare meta.justifies as an inline literal array')
  }, 120_000)

  it('takes justifications from nested describes and keeps them through unrelated test edits', () => {
    const placeholder = '0'.repeat(64)
    const testLines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { f } from './sign.ts'",
      "describe('outer', () => {",
      "  describe('f', { meta: { justifies: [ENTRY] } }, () => {",
      "    it('gets zero', () => { expect(f(true, 0)).toBe(0) })",
      '  })',
      '})',
    ]
    const sourceLines = ['export const f = (take: boolean, n: number): number => {', '  if (take) return n * 2', '  return 1', '}', '']
    const { root, output: initial } = recordedOf(
      testLines.map((line) => line.replace('ENTRY', '')),
      sourceLines,
    )
    // Matches the question and basis for changing the arithmetic operator.
    const questionPattern = /id: (tell\|src\/sign\.ts\|f\|\d+\|n \* 2)\n\s+basis: ([a-f0-9]{64})/
    const [, id, initialBasis] = initial.match(questionPattern) ?? []
    assert(id && initialBasis, initial)
    const reason = 'The arithmetic is kept by design.'
    const testFile = join(root, 'src/sign.test.ts')
    const writeEntry = (basis: string, writtenReason = reason): void => writeFileSync(testFile, testLines.join('\n').replace('ENTRY', JSON.stringify({ id, basis, reason: writtenReason })))
    writeEntry(placeholder)
    const unrelated = join(root, 'src/unrelated.test.ts')
    writeFileSync(unrelated, "import { expect, it } from 'vite-plus/test'\nimport { f } from './sign.ts'\nit('loads f', () => expect(typeof f).toBe('function'))\n")
    const stale = recordAt(root, []).output
    expect(stale).toContain(`justified as "${reason}", but its basis changed since`)
    // Matches the basis printed under this entry's own id, since another tell question shares its code.
    const basis = stale.match(new RegExp(`id: ${id.replaceAll(/[|*]/g, '\\$&')}\\n\\s+basis: ([a-f0-9]{64})`))?.[1]
    assert(basis, stale)
    const verdictBases = (): string[][] => {
      return readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
        .filter(({ file }) => file === 'src/sign.test.ts')
        .flatMap(({ verdicts }) => verdicts.map(({ key, basis }) => [key, basis]))
    }
    const originalVerdictBases = verdictBases()
    expect(originalVerdictBases.length).toBeGreaterThan(0)
    const rewrittenReason = 'A longer explanation for keeping the arithmetic.'
    writeEntry('1'.repeat(64), rewrittenReason)
    const rewritten = recordAt(root, []).output
    expect(rewritten).toContain(`justified as "${rewrittenReason}", but its basis changed since`)
    // Matches every question id paired with the basis printed immediately after it.
    const basesOf = (output: string): string[][] => [...output.matchAll(/id: ([^\n]+)\n\s+basis: ([a-f0-9]{64})/g)].map(([, id, digest]) => [String(id), String(digest)])
    expect(basesOf(rewritten)).toEqual(basesOf(stale))
    expect(verdictBases()).toEqual(originalVerdictBases)
    const repeated = recordAt(root, []).output
    expect(basesOf(repeated)).toEqual(basesOf(rewritten))
    expect(verdictBases()).toEqual(originalVerdictBases)
    writeEntry(basis)
    const accepted = recordAt(root, []).output
    expect(accepted).toContain(`reason: ${reason}`)
    writeFileSync(unrelated, "import { expect, it } from 'vite-plus/test'\nimport { f } from './sign.ts'\nit('only loads f', () => expect(typeof f).toBe('function'))\n")
    const afterEdit = recordAt(root, []).output
    expect(afterEdit).toContain(`reason: ${reason}`)
    writeFileSync(testFile, readFileSync(testFile, 'utf8').replace('toBe(0)', 'toEqual(0)'))
    const afterWitnessEdit = recordAt(root, []).output
    expect(afterWitnessEdit).toContain(`justified as "${reason}", but its basis changed since`)
  }, 360_000)

  it('names the suite with malformed justification metadata', () => {
    const lines = ["import { describe, it } from 'vite-plus/test'", "describe('sign', { meta: { justifies: [{ id: 'wrong', basis: 'wrong', reason: ' ' }] } }, () => {", "  it('runs', () => {})", '})']
    const { output } = recordedOf(lines)
    expect(output).toContain('src/sign.test.ts::sign meta.justifies must list')
  }, 120_000)

  it('names both describes that justify one question', () => {
    const entry = JSON.stringify({ id: 'reach|src/sign.ts|sign|0|x', basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('first', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`, `describe('second', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`]
    const { output } = recordedOf(lines)
    expect(output).toContain('src/sign.test.ts::first and src/sign.test.ts::second both justify')
  }, 120_000)

  it('asks to remove a suite justification whose question is gone', () => {
    const id = 'crush|src/sign.ts|sign|0|gone'
    const entry = JSON.stringify({ id, basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('sign', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`]
    const { output } = recordedOf(lines)
    expect(output).toContain(`a justification of ${id} names no question crush asks`)
  }, 120_000)

  it('searches a caught site for a second catcher only in judge:redundant, leaving a plain judge at the first catch', () => {
    // Arrange
    const testLines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      "describe('first group', () => {",
      "  it('signs both ways', () => expect([sign(1), sign(0)]).toEqual(['positive', 'other']))",
      '})',
      "describe('second group', () => {",
      "  it('also signs both ways', () => expect([sign(1), sign(0)]).toEqual(['positive', 'other']))",
      '})',
      '',
    ]
    const { root } = recordedOf(testLines)
    const secondCatchersOf = (): (string | null)[] => {
      const parts = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
      return parts.flatMap(({ verdicts }) => verdicts.filter(({ status }) => status === 'caught').map(({ backup }) => backup))
    }
    const plain = secondCatchersOf()

    // Act
    recordAt(root, [], { redundant: true })
    const redundant = secondCatchersOf()

    // Assert
    expect({ plain: plain.length > 0 && plain.every((backup) => backup === null), redundant: redundant.some((backup) => backup !== null) }).toEqual({ plain: true, redundant: true })
  }, 240_000)

  it('asks no catching test for an answer and prints current closed question ids for a refused one', () => {
    // Arrange
    const testLines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      "describe('first group', () => {",
      "  it('signs both ways', () => expect([sign(1), sign(0)]).toEqual(['positive', 'other']))",
      '})',
      "describe('second group', () => {",
      "  it('also signs both ways', () => expect([sign(1), sign(0)]).toEqual(['positive', 'other']))",
      '})',
      "it('catches nothing', () => expect(true).toBe(true))",
      "it('only enters sign', () => { sign(0) })",
      '',
    ]

    // Act
    const settings = { removableTests: 'all', steps: false }
    const { root, output } = recordedOf(testLines, signLines, [], [], settings)

    // Assert
    expect(output).not.toMatch(/id: answers\|/)

    // Act
    const answered = testLines.map((line) => {
      return line
        .replace("it('signs both ways',", "it('signs both ways', { meta: { answers: 'tell|src/sign.ts|sign|0|n > 0' } },")
        .replace("it('also signs both ways',", "it('also signs both ways', { meta: { answers: 'tell|src/sign.ts|sign|0|n > 9' } },")
        .replace("it('only enters sign',", "it('only enters sign', { meta: { answers: 'tell|src/sign.ts|sign|0|n > 9' } },")
    })
    writeFileSync(join(root, 'src/sign.test.ts'), answered.join('\n'))
    // Which closed questions a test catches beyond its file's first catch shows only once judge:redundant searched each catch's other tests.
    const next = recordAt(root, [], { redundant: true }).output

    // Assert
    expect(next).not.toContain('answers|src/sign.test.ts|first group|0|signs both ways')
    expect(next).not.toContain('does not catch the change it answers for')
    expect(next).not.toContain('answers|src/sign.test.ts|second group|0|also signs both ways')
    expect(next).toContain('also signs both ways answers tell|src/sign.ts|sign|0|n > 9, but names no question crush asks, so remove this meta.answers declaration')
    expect(next).toContain('answers: "tell|src/sign.ts|sign|0|n > 0"')
    expect(next).toMatch(/only enters sign answers [^\n]+but names no question crush asks, so remove this meta\.answers declaration\n(?:[ \t]+[^\n]+\n)*?[ \t]+`answers: "call\|src\/sign\.ts\|sign\|0\|sign"`/)
  }, 240_000)

  it('runs the project tests in the pool the project configures, so a test changing the working folder still judges its sites', () => {
    // Arrange
    const testLines = [
      "import { expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      "it('names the sign from the working folder', () => {",
      '  process.chdir(process.cwd())',
      "  expect([sign(1), sign(0)]).toEqual(['positive', 'other'])",
      '})',
      '',
    ]

    // Act
    const { root } = recordedOf(testLines)

    // Assert
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect({ passed: run?.tests.map(({ passed }) => passed), unreached: run?.verdicts.filter(({ status }) => status === 'unreached').length }).toEqual({ passed: [true], unreached: 0 })
  }, 120_000)

  it('keeps no call of a test file refused for a stale plan, dropping the calls an earlier record kept', () => {
    // Arrange
    const cleanLines = ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', "it('signs a positive', () => {", "  expect(sign(1)).toBe('positive')", '})', '']
    const { root } = recordedOf(cleanLines)
    const changingLines = [
      "import { appendFileSync } from 'node:fs'",
      "import { expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      "it('signs a positive while its source changes', () => {",
      "  appendFileSync(new URL('./sign.ts', import.meta.url), 'export const other = 1\\n')",
      "  expect(sign(1)).toBe('positive')",
      '})',
      '',
    ]
    writeFileSync(join(root, 'src/sign.test.ts'), changingLines.join('\n'))

    // Act
    recordAt(root, [])

    // Assert
    expect(readCurrentOf(recordPathOf(root), getExportCalls)).toEqual([])
  }, 240_000)

  it('leaves every site of a source that changed during the run unjudged, naming it, rather than judging it against a stale plan', () => {
    // Arrange
    const testLines = [
      "import { appendFileSync } from 'node:fs'",
      "import { expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      "it('signs a positive while its source changes', () => {",
      "  appendFileSync(new URL('./sign.ts', import.meta.url), 'export const other = 1\\n')",
      "  expect(sign(1)).toBe('positive')",
      '})',
      '',
    ]

    // Act
    const { root, output } = recordedOf(testLines)

    // Assert
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    const facts = { statuses: [...new Set(run?.verdicts.map(({ status }) => status))], isNamed: output.includes('changed during the run: src/sign.ts') }
    expect(facts).toEqual({ statuses: ['unjudged'], isNamed: true })
  }, 120_000)

  it('reports the sites a stale plan left unjudged by the source that changed, blaming no mutant and asking nothing of the steps of tests no rerun measured', () => {
    // Arrange
    const testLines = [
      "import { appendFileSync } from 'node:fs'",
      "import { expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      "it('signs a positive while its source changes', () => {",
      "  appendFileSync(new URL('./sign.ts', import.meta.url), '\\n')",
      "  expect(sign(1)).toBe('positive')",
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines)

    // Assert
    const facts = {
      isStale: output.includes('sites in src/sign.test.ts are unjudged, since src/sign.ts changed during the run, so the next run judges them'),
      isBlamingMutant: output.includes('left its module state broken'),
      isAskingSteps: output.includes('`signs a positive while its source changes`'),
    }
    expect(facts, output).toEqual({ isStale: true, isBlamingMutant: false, isAskingSteps: false })
  }, 120_000)

  it('reads a test file refused for a stale plan as loading its own sources alone, whichever refused file its worker ran before it', () => {
    // Arrange
    const staleLinesOf = (name: string): string[] => [
      "import { appendFileSync } from 'node:fs'",
      "import { expect, it } from 'vite-plus/test'",
      `import { sign } from './${name}.ts'`,
      '',
      "it('signs a positive while its source changes', () => {",
      `  appendFileSync(new URL('./${name}.ts', import.meta.url), 'export const other = 1\\n')`,
      "  expect(sign(1)).toBe('positive')",
      '})',
      '',
    ]
    const { root } = recordedOf(staleLinesOf('sign'))
    // Crush judges in three workers, so the fourth file runs in a worker that refused a file before it.
    const names = ['sign', 'one', 'two', 'three']
    for (const name of names) {
      writeFileSync(join(root, `src/${name}.ts`), signLines.join('\n'))
      writeFileSync(join(root, `src/${name}.test.ts`), staleLinesOf(name).join('\n'))
    }

    rmSync(join(root, '.crush'), { recursive: true, force: true })

    // Act
    recordAt(root, [])

    // Assert
    const parts = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    const reads = Object.fromEntries(parts.map((part) => [part.file, part.reads.map(({ path }) => path)]))
    expect(reads).toEqual({ 'src/sign.test.ts': ['src/sign.ts'], 'src/one.test.ts': ['src/one.ts'], 'src/two.test.ts': ['src/two.ts'], 'src/three.test.ts': ['src/three.ts'] })
  }, 240_000)

  it('leaves unjudged every site after one whose mutant broke the module state, once its source changed and the file cannot load again', () => {
    // Arrange
    const sourceLines = [
      'const open: string[] = []',
      '',
      'export const enter = (name: string): number => open.push(name)',
      '',
      'export const leave = (name: string): void => {',
      '  if (open.at(-1) === name) open.pop()',
      '}',
      '',
      'export const depth = (): number => open.length + 0',
      '',
    ]
    // The second run of the first test is a rerun after the baseline, so the source changes while sites are judged, before the broken state forces a reload.
    const testLines = [
      "import { appendFileSync } from 'node:fs'",
      "import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'",
      "import { depth, enter, leave } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      "it('is empty outside every suite', () => {",
      '  runs += 1',
      "  if (runs === 2) appendFileSync(new URL('./sign.ts', import.meta.url), 'export const other = 1\\n')",
      '  expect(depth()).toBe(0)',
      '})',
      '',
      "describe('inner', () => {",
      "  beforeEach(() => enter('a'))",
      "  afterEach(() => leave('a'))",
      "  it('is one deep inside the suite', () => expect(depth()).toBe(1))",
      '})',
      '',
    ]

    // Act
    const { root } = recordedOf(testLines, sourceLines)

    // Assert
    const after = verdictsMatching(root, ({ kind, file, owner }) => kind === 'ArithmeticOperator' && file === 'src/sign.ts' && owner === 'depth').map(({ status }) => status)
    expect(after).toEqual(['unjudged'])
  }, 240_000)

  it('asks a test whose two unforced reruns do different work to make it steady, never whether its count grew or fell', () => {
    // Arrange
    const sourceLines = [
      'let calls = 0',
      '',
      'export const total = (items: number[]): number => {',
      '  calls += 1',
      '  for (let pass = 0; pass < calls; pass += 1) items.at(0)',
      '  if (!items.length) return 0',
      '  let sum = 0',
      '  for (const item of items) sum += item',
      '  return sum',
      '}',
      '',
    ]
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { total } from './sign.ts'", '', "it('totals none and some', { meta: { steps: 3 } }, () => {", '  expect([total([]), total([1, 2])]).toEqual([0, 3])', '})', '']

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect([output.includes('`totals none and some` does different work on two runs with nothing forced'), output.includes('its test states 3')]).toEqual([true, false])
  }, 120_000)

  it('asks a test whose baseline does other work than its two agreeing reruns to make it steady, since the steps it states are the baseline', () => {
    // Arrange
    const sourceLines = [
      'let calls = 0',
      '',
      'export const total = (items: number[]): number => {',
      '  calls += 1',
      '  for (let pass = 0; pass < Math.min(calls, 2); pass += 1) items.at(0)',
      '  let sum = 0',
      '  for (const item of items) sum += item',
      '  return sum',
      '}',
      '',
    ]
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { total } from './sign.ts'", '', "it('totals some', { meta: { steps: 3 } }, () => {", '  expect(total([1, 2])).toEqual(3)', '})', '']

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`totals some` does different work on two runs with nothing forced')).toBe(true)
  }, 120_000)

  it('keeps a steady test steady when its suite teardown does more work on a later run, since the hooks have their own budget', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, beforeAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let isReady = false',
      'let runs = 0',
      '',
      'beforeAll(() => {',
      '  setup(4)',
      '  isReady = true',
      '})',
      '',
      'afterAll(() => {',
      '  isReady = false',
      '  runs += 1',
      '  setup(runs < 3 ? 4 : 5000)',
      '})',
      '',
      "it('requires setup', () => {",
      '  expect(isReady).toBe(true)',
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`requires setup` does different work on two runs with nothing forced')).toBe(false)
  }, 120_000)

  it('ends a rerun whose suite teardown loops forever at the hooks ceiling, reading the test as unsteady rather than hanging', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'afterAll(() => {',
      '  runs += 1',
      '  while (runs >= 3) setup(1)',
      '})',
      '',
      "it('requires teardown', { meta: { steps: 1 } }, () => {",
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output, isFinished } = recordedOf(testLines, sourceLines)

    // Assert
    expect([isFinished, output.includes('`requires teardown` does different work on two runs with nothing forced')]).toEqual([true, true])
  }, 240_000)

  it('keeps the hooks ceiling apart from the test body, so a large steady body under a large setup stays steady', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, beforeAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'beforeAll(() => {',
      '  runs += 1',
      '  setup(runs === 3 ? 1_000_000 : 4)',
      '})',
      '',
      'afterAll(() => {',
      '  expect(value()).toBe(1)',
      '})',
      '',
      "it('has a large steady body', () => {",
      '  const n = 500_000',
      '  expect(setup(n)).toBe((n * (n - 1)) / 2)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`has a large steady body` does different work on two runs with nothing forced')).toBe(false)
  }, 240_000)

  it('reads a test unsteady when its first suited rerun meets the hooks ceiling, never falling back to plain reruns that skip the teardown', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'afterAll(() => {',
      '  runs += 1',
      '  while (runs >= 2) setup(1)',
      '})',
      '',
      "it('requires teardown', { meta: { steps: 1 } }, () => {",
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`requires teardown` does different work on two runs with nothing forced')).toBe(true)
  }, 240_000)

  it('reads a test unsteady when its suited rerun meets the hooks ceiling after an earlier hook failed', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, beforeAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'beforeAll(() => {',
      "  if (runs === 1) throw new Error('setup failed first')",
      '})',
      '',
      'afterAll(() => {',
      '  runs += 1',
      '  while (runs >= 2) setup(1)',
      '})',
      '',
      "it('requires teardown', { meta: { steps: 1 } }, () => {",
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`requires teardown` does different work on two runs with nothing forced')).toBe(true)
  }, 240_000)

  it('reads a test unsteady when its second suited rerun meets the hooks ceiling, though its teardown catches the stop', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'afterAll(() => {',
      '  runs += 1',
      '  try {',
      '    while (runs === 3) setup(1)',
      '  } catch {',
      '    runs += 0',
      '  }',
      '})',
      '',
      "it('requires teardown', { meta: { steps: 1 } }, () => {",
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`requires teardown` does different work on two runs with nothing forced')).toBe(true)
  }, 240_000)

  it('asks the same of a test under a suite hook, measuring its reruns without the hook as its baseline is', () => {
    // Arrange
    const sourceLines = [
      'let calls = 0',
      '',
      'export const total = (items: number[]): number => {',
      '  calls += 1',
      '  for (let pass = 0; pass < Math.min(calls, 2); pass += 1) items.at(0)',
      '  let sum = 0',
      '  for (const item of items) sum += item',
      '  return sum',
      '}',
      '',
    ]
    const testLines = [
      "import { beforeAll, expect, it } from 'vite-plus/test'",
      "import { total } from './sign.ts'",
      '',
      'beforeAll(() => {})',
      '',
      "it('totals some', { meta: { steps: 3 } }, () => {",
      '  expect(total([1, 2])).toEqual(3)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`totals some` does different work on two runs with nothing forced')).toBe(true)
  }, 120_000)

  // A source whose `mode` is built once when the module loads, as an Effect Layer is, from a fork its tests never take themselves.
  const loadLines = ["export const modeOf = (env: string | undefined): string => (env === 'ci' ? 'ci' : 'local')", '', 'export const mode = modeOf(process.env.CRUSH_LOAD_MODE)', '']

  // The verdict of each crush on `env === 'ci'` and the tests credited with its false side, from one recorded project.
  const loadTimeOf = (testLines: string[]): { removingFalse: Verdict | undefined; falseSide: string[] | undefined } => {
    const { root } = recordedOf(testLines, loadLines)
    using record = currentRecordOf(recordPathOf(root))
    const plan = getPlan(record)
    const crushes = plan.files.flatMap(({ crushes: each }) => each).filter(({ code }) => code === "env === 'ci'")
    const matching = new Set(crushes.map(({ decision }) => decision))
    const points = new Set(plan.files.flatMap(({ path, points: each }) => each.filter(({ decision }) => matching.has(decision)).map(({ decision }) => pointKeyOf(path, decision))))
    const [run] = getJudged(record, { withHits: true })
    const verdictOf = (forced: boolean | 'once'): Verdict | undefined => {
      const forcedKey = crushes.find((crush) => crush.forced === forced)?.key
      return run?.verdicts.find(({ key }) => key === forcedKey)
    }
    const falseSide = run?.hits.filter(({ siteKey, side }) => points.has(siteKey) && side === 'false').map(({ testKey }) => testKey)
    return { removingFalse: verdictOf(true), falseSide }
  }

  it('credits a fork side taken while the module loads to every passing test of the file, and judges it in a fresh run with the removal on from the start', () => {
    const testLines = [
      "import { expect, it } from 'vite-plus/test'",
      "import { mode, modeOf } from './sign.ts'",
      '',
      "it('loads local', () => {",
      "  expect(mode).toBe('local')",
      '})',
      '',
      "it('names ci', () => {",
      "  expect(modeOf('ci')).toBe('ci')",
      '})',
      '',
    ]
    const { removingFalse, falseSide } = loadTimeOf(testLines)
    expect({ falseSide, status: removingFalse?.status, catcher: removingFalse?.catcher }).toEqual({
      falseSide: ['["src/sign.test.ts",[],"loads local",0]', '["src/sign.test.ts",[],"names ci",0]'],
      status: 'caught',
      catcher: '["src/sign.test.ts",[],"loads local",0]',
    })
  }, 240_000)

  it('credits a load-time side to the passing tests only, leaving out a test whose baseline failed', () => {
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { mode } from './sign.ts'", '', "it('fails', () => {", '  expect(1).toBe(2)', '})', '', "it('loads local', () => {", "  expect(mode).toBe('local')", '})', '']
    expect(loadTimeOf(testLines).falseSide).toEqual(['["src/sign.test.ts",[],"loads local",0]'])
  }, 240_000)

  it('judges no load-time site when no test of the file passes, starting no fresh run', () => {
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { mode } from './sign.ts'", '', "it('fails', () => {", "  expect(mode).toBe('ci')", '})', '']
    expect(loadTimeOf(testLines).removingFalse?.status).toBe('unreached')
  }, 240_000)

  it('gives a forced rider its own tick budget after a heavy suite hook', () => {
    const source = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', "export const label = (n: number): string => (n > 0 ? 'same' : 'same')"]
    const verdictsByHookSize = [5, 5000].map((size) => {
      const { root } = recordedOf(
        [
          "import { beforeAll, expect, it } from 'vite-plus/test'",
          "import { label, setup } from './sign.ts'",
          'let total = 0',
          `beforeAll(() => { total = setup(${size}) })`,
          "it('labels', () => { expect(total).toBeGreaterThan(0); expect(label(1)).toBe('same') })",
        ],
        source,
      )
      return readCurrentOf(recordPathOf(root), (record) => {
        const keys = new Set(getPlan(record).files.flatMap(({ crushes }) => crushes.filter(({ owner, code }) => owner === 'label' && code === 'n > 0').map(({ key }) => key)))
        return getJudged(record, { withHits: false }).flatMap(({ verdicts }) => verdicts.filter(({ key }) => keys.has(key)).map(({ status }) => status))
      })
    })
    expect(verdictsByHookSize.map((statuses) => statuses.toSorted())).toEqual([
      ['survived', 'unreached'],
      ['survived', 'unreached'],
    ])
  }, 240_000)

  it('keeps a harmless load-time candidate after dropping an incompatible body candidate', () => {
    const { root } = recordedOf(
      [
        "import { expect, it } from 'vite-plus/test'",
        "import { base } from './base.ts'",
        "import { clamp } from './sign.ts'",
        "it('clamps a negative', () => expect(clamp(-5)).toBe(0))",
        "it('keeps a positive', () => expect(clamp(3) * base).toBe(3))",
      ],
      ['export const clamp = (n: number): number => {', '  if (n < 0) n = 0', '  if (n <= 0) n = 0', '  return n', '}'],
      [['src/base.ts', "const make = (): string => (process.env.CRUSH_NEVER_SET_X ? 'a' : 'b')\nexport const label = make()\nexport const base = 1\n"]],
    )
    using record = currentRecordOf(recordPathOf(root))
    const dropped = getVerified(record).flatMap((check) => check.dropped.map(({ key }) => key))
    const plan = getPlan(record)
    const candidates = new Set(getCandidates(record).map(({ key }) => key))
    const loadTime = plan.files.flatMap(({ crushes }) => crushes.filter(({ owner, key }) => owner === 'make' && candidates.has(key)).map(({ key }) => key))
    const body = new Set(plan.files.flatMap(({ crushes }) => crushes.filter(({ owner }) => owner === 'clamp').map(({ key }) => key)))
    expect(loadTime).toHaveLength(1)
    expect(dropped.some((key) => body.has(key))).toBe(true)
    expect(dropped).not.toContain(loadTime[0])
  }, 240_000)

  it('catches a removal that sends code run while the module loads into a loop, stopped by the step limit of the load', () => {
    const sourceLines = ['let ready = false', '', 'export const settle = (): void => {', '  ready = true', '}', '', 'export const isReady = (): boolean => ready', '', 'while (!ready) settle()', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { isReady } from './sign.ts'", '', "it('is ready once loaded', () => {", '  expect(isReady()).toBe(true)', '})', '']
    const { root } = recordedOf(testLines, sourceLines)
    using record = currentRecordOf(recordPathOf(root))
    const site = getPlan(record)
      .files.flatMap(({ switches }) => switches)
      .find(({ code, replacement }) => code === 'true' && replacement === '(false)')
    const [run] = getJudged(record, { withHits: false })
    expect(run?.verdicts.find(({ key }) => key === site?.key)?.status).toBe('caught')
  }, 240_000)

  it('puts back the stack depth a mutant left changed, so a later inline snapshot still finds its frame', () => {
    // Arrange
    const sourceLines = [
      'export const count = (n: number): number => {',
      '  let i = 0',
      '  while (i < n) i++',
      '  return i',
      '}',
      '',
      'export const limited = (n: number): number => {',
      '  const before = Error.stackTraceLimit',
      '  try {',
      '    Error.stackTraceLimit = 0',
      '    return count(n)',
      '  } finally {',
      '    Error.stackTraceLimit = before',
      '  }',
      '}',
      '',
      "export const sign = (n: number): string => (n > 0 ? 'positive' : 'other')",
      '',
    ]
    const testLines = [
      "import { expect, it } from 'vite-plus/test'",
      "import { limited, sign } from './sign.ts'",
      '',
      "it('counts under a limit', () => expect(limited(3)).toBe(3))",
      '',
      'it(\'signs a positive\', () => expect(sign(1)).toMatchInlineSnapshot(`"positive"`))',
      '',
    ]

    // Act
    const { root, output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output).not.toContain("Couldn't infer stack frame")
    const caught = verdictsMatching(root, ({ code }) => code === 'i < n').map(({ status }) => status)
    expect(caught).toContain('caught')
  }, 240_000)

  it('holds back load-time crushes that each fall alone but break the module load together, checking them in a fresh run with all candidates on', () => {
    // Arrange
    const sourceLines = ['const left = (on: boolean): number => (on ? 1 : 0)', '', 'const right = (on: boolean): number => (on ? 1 : 0)', '', 'export const sum = left(true) + right(true)', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { sum } from './sign.ts'", '', "it('sums to more than none', () => {", '  expect(sum).toBeGreaterThan(0)', '})', '']

    // Act
    const { root } = recordedOf(testLines, sourceLines)

    // Assert
    using record = currentRecordOf(recordPathOf(root))
    const removals = getPlan(record)
      .files.flatMap(({ crushes }) => crushes)
      .filter(({ code, forced }) => code === 'on' && forced === false)
      .map(({ key }) => key)
    const dropped = new Set(getVerified(record).flatMap((check) => check.dropped.map(({ key }) => key)))
    const candidates = new Set(getCandidates(record).map(({ key }) => key))
    expect({ candidates: removals.every((key) => candidates.has(key)), dropped: removals.every((key) => dropped.has(key)) }).toEqual({ candidates: true, dropped: true })
  }, 240_000)

  // A source whose `base` is built at load from the same `twice` a test also calls in its body.
  const bothLines = ['export const twice = (n: number): number => n * 2', '', 'export const base = twice(1)', '']

  // The catcher of the mutant turning `n * 2` into `n / 2`, from one recorded project.
  const halvingCaughtBy = (testLines: string[]): string | null | undefined => {
    const { root } = recordedOf(testLines, bothLines)
    using record = currentRecordOf(recordPathOf(root))
    const site = getPlan(record)
      .files.flatMap(({ switches }) => switches)
      .find(({ code, replacement }) => code === 'n * 2' && replacement === '(n / 2)')
    const [run] = getJudged(record, { withHits: false })
    return run?.verdicts.find(({ key }) => key === site?.key)?.catcher
  }

  it('judges a site reached at load and by a test body by rerunning that body first, keeping the catch it gives', () => {
    const testLines = [
      "import { expect, it } from 'vite-plus/test'",
      "import { base, twice } from './sign.ts'",
      '',
      "it('reads the base', () => {",
      '  expect(base).toBe(2)',
      '})',
      '',
      "it('doubles three', () => {",
      '  expect(twice(3)).toBe(6)',
      '})',
      '',
    ]
    expect(halvingCaughtBy(testLines)).toBe('["src/sign.test.ts",[],"doubles three",0]')
  }, 240_000)

  it('judges a site reached at load and by a test body in a fresh run when rerunning the body catches nothing', () => {
    const testLines = [
      "import { expect, it } from 'vite-plus/test'",
      "import { base, twice } from './sign.ts'",
      '',
      "it('reads the base', () => {",
      '  expect(base).toBe(2)',
      '})',
      '',
      "it('doubles none', () => {",
      '  expect(twice(0)).toBe(0)',
      '})',
      '',
    ]
    expect(halvingCaughtBy(testLines)).toBe('["src/sign.test.ts",[],"reads the base",0]')
  }, 240_000)

  // A fake helper of the refuses kind, which hands back its value or throws on a missing one, and a source calling it under a renamed import.
  const needLines = ['export const need = (value: number | undefined): number => {', "  if (value === undefined) throw new Error('missing')", '  return value', '}', '']
  const needCalls = ["import { need as must } from './need.ts'", '', 'export const double = (value: number | undefined): number => must(value) * 2', '']
  const needTests = [
    "import { expect, it } from 'vite-plus/test'",
    "import { double } from './sign.ts'",
    '',
    "it('doubles', () => {",
    '  expect(double(2)).toBe(4)',
    '})',
    '',
    "it('refuses a missing value', () => {",
    '  expect(() => double(undefined)).toThrow()',
    '})',
    '',
  ]
  const needPlugin: ForkPlugin = { name: 'need', export: { module: 'src/need.ts', name: 'need' }, arity: 1, removals: ['$0 ?? 0'] }

  // The verdicts of the plugin's sites in one recorded project, and how many of the run's verdicts were reused.
  const pluginVerdictsOf = (root: string): { statuses: string[]; reused: number } => {
    using record = currentRecordOf(recordPathOf(root))
    const switches = getPlan(record).files.flatMap((file) => file.switches)
    const keys = new Set(switches.filter(({ mutator }) => mutator === 'Plugin').map(({ key }) => key))
    const [run] = getJudged(record, { withHits: false })
    return { statuses: (run?.verdicts ?? []).filter(({ key }) => keys.has(key)).map(({ status }) => status), reused: run?.reused ?? 0 }
  }

  it("judges a plugin's removal of a call reached through a renamed import, caught by the test that needs the refusal", () => {
    const { root } = recordedOf(needTests, needCalls, [], [needPlugin])
    writeFileSync(join(root, 'src/need.ts'), needLines.join('\n'))
    recordAt(root, [needPlugin])
    expect(pluginVerdictsOf(root).statuses).toEqual(['caught'])
  }, 240_000)

  it('reuses no verdict once the plugins change, since every verdict rests on them', () => {
    const { root } = recordedOf(needTests, needCalls, [], [needPlugin])
    writeFileSync(join(root, 'src/need.ts'), needLines.join('\n'))
    recordAt(root, [needPlugin])
    const kept = recordAt(root, [needPlugin])
    const keptReused = pluginVerdictsOf(kept.root).reused
    recordAt(root, [{ ...needPlugin, removals: ['$0 ?? 1'] }])
    expect({ keptReused: keptReused > 0, changedReused: pluginVerdictsOf(root).reused }).toEqual({ keptReused: true, changedReused: 0 })
  }, 480_000)

  it('reads a dropped operand survived when tests reached it but none took the side its drop removes, since nothing would notice the drop', () => {
    // Arrange
    const sourceLines = ['export const ok = (a: boolean, b: boolean): number => {', '  if (a || b) return 1', '  return 0', '}', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { ok } from './sign.ts'", '', "it('oks the second', () => {", '  expect(ok(false, true)).toBe(1)', '})', '']

    // Act
    const { root } = recordedOf(testLines, sourceLines)

    // Assert
    const dropped = verdictsMatching(root, ({ kind, code }) => kind === 'drop-operand' && code === 'a')
    expect(dropped.map(({ status }) => status)).toEqual(['survived'])
  }, 120_000)

  it('saves the two counts of sites planning left out', () => {
    // Arrange
    const sourceLines = ['export const tone = (x: number): boolean => cva(x + 1) === 2', 'const cva = (n: number): number => n', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { tone } from './sign.ts'", '', "it('tones', () => {", '  expect(tone(1)).toBe(true)', '})', '']
    const { root } = recordedOf(testLines, sourceLines)

    // Act
    recordAt(root, [], { mutation: { excludedCalls: ['cva'] } })

    // Assert
    // Inside the call, `x + 1` takes an ArithmeticOperator, a NumberLiteral and two OperandDeletion mutants; EmptyReturn's `true` and `false` repeat ConditionalExpression's on the comparison.
    const plan = readCurrentOf(recordPathOf(root), getPlan)
    expect(plan.files.map(({ left }) => left)).toEqual([{ excluded: 4, overlap: 2 }])
  }, 240_000)

  it('keeps a failing load entry for a test file that throws while it loads, so its part never reads as one with no tests', () => {
    // Arrange
    const testLines = ["import { it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', "throw new Error('cannot load')", '', "it('signs', () => sign(1))", '']

    // Act
    const { root } = recordedOf(testLines)

    // Assert
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(run?.tests.map(({ key, passed, failure }) => ({ key, passed, failure }))).toEqual([{ key: '["src/sign.test.ts",null]', passed: false, failure: 'cannot load' }])
  }, 120_000)

  it('reruns a weighed site only on the tests whose baseline saw its replacement give another value, and reads it survived when none did', () => {
    // Arrange
    const sourceLines = ['export const twice = (n: number): number => n * 2', '']
    const testsOf = (inputs: number[]): string[] => [
      "import { expect, it } from 'vite-plus/test'",
      "import { twice } from './sign.ts'",
      '',
      ...inputs.flatMap((n) => [`it('doubles ${n}', () => {`, `  expect(twice(${n})).toBe(${n * 2})`, '})', '']),
    ]
    const halvingOf = (root: string): { status: string | undefined; reruns: number | undefined } => {
      const [verdict] = verdictsMatching(root, ({ kind }) => kind === 'ArithmeticOperator')
      return { status: verdict?.status, reruns: verdict?.reruns }
    }

    // Act
    const told = recordedOf(testsOf([0, 4]), sourceLines)
    const untold = recordedOf(testsOf([0]), sourceLines)

    // Assert
    expect({ told: halvingOf(told.root), untold: halvingOf(untold.root) }).toEqual({ told: { status: 'caught', reruns: 1 }, untold: { status: 'survived', reruns: 0 } })
  }, 240_000)

  it('judges a weighed site again once a test comes to reach it untold, rather than reusing the unreached verdict from before', () => {
    // Arrange
    const sourceLines = ['export const f = (take: boolean, n: number): number => {', '  if (take) return n * 2', '  return 0', '}', '']
    const testsOf = (take: boolean): string[] => ["import { expect, it } from 'vite-plus/test'", "import { f } from './sign.ts'", '', "it('gets zero', () => {", `  expect(f(${take}, 0)).toBe(0)`, '})', '']
    const { root } = recordedOf(testsOf(false), sourceLines)
    writeFileSync(join(root, 'src/sign.test.ts'), testsOf(true).join('\n'))

    // Act
    recordAt(root, [])

    // Assert
    const [verdict] = verdictsMatching(root, ({ kind }) => kind === 'ArithmeticOperator')
    expect(verdict?.status).toBe('survived')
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

  it('counts the reruns judging made before a fresh load judged a site code reached at load, beside those of the fresh load', () => {
    // Arrange
    const sourceLines = ['export const twice = (n: number): number => n * 2', '']
    const testLines = ["import { it } from 'vite-plus/test'", "import { twice } from './sign.ts'", '', 'twice(4)', '', "it('runs twice', () => {", '  twice(4)', '})', '']

    // Act
    const { root } = recordedOf(testLines, sourceLines)

    // Assert
    const [verdict] = verdictsMatching(root, ({ kind }) => kind === 'ArithmeticOperator')
    expect(verdict?.reruns).toBe(2)
  }, 240_000)

  it('judges every verdict again on a fresh record, while the record after it still reuses what that one judged', () => {
    // Arrange
    const { root } = recordedOf(needTests, needCalls, [], [needPlugin])
    writeFileSync(join(root, 'src/need.ts'), needLines.join('\n'))
    recordAt(root, [needPlugin])

    // Act
    rmSync(recordPathOf(root))
    const freshReused = pluginVerdictsOf(recordAt(root, [needPlugin]).root).reused
    const afterReused = pluginVerdictsOf(recordAt(root, [needPlugin]).root).reused

    // Assert
    expect({ freshReused, afterReused: afterReused > 0 }).toEqual({ freshReused: 0, afterReused: true })
  }, 480_000)

  it('reuses every site a record of two files judged once nothing changed, rerunning nothing', () => {
    // Arrange
    const unchecked = (title: string): string[] => ["import { it } from 'vite-plus/test'", "import { sign } from './sign.ts'", `it('${title}', () => {`, '  sign(1)', '  sign(-1)', '})', '']
    const { root, output: first } = recordedOf(unchecked('signs in a'), signLines, [['src/other.test.ts', unchecked('signs in other').join('\n')]])
    const judgeRerunsOf = (output: string): number => Number(output.match(/judge [\d.]+ s, (\d+) reruns/)?.[1])

    // Act
    const { output: second } = recordAt(root, [])

    // Assert
    expect({ first: judgeRerunsOf(first) > 0, second: judgeRerunsOf(second) }).toEqual({ first: true, second: 0 })
  }, 240_000)

  it('keeps every verdict when a setting changes that only says which tests run or what is asked, as the removable tests', () => {
    // Arrange
    const { root } = recordedOf(needTests, needCalls, [], [needPlugin])
    writeFileSync(join(root, 'src/need.ts'), needLines.join('\n'))
    recordAt(root, [needPlugin])
    recordAt(root, [needPlugin])

    // Act
    const { root: after } = recordAt(root, [needPlugin], { removableTests: 'all' })

    // Assert
    expect(pluginVerdictsOf(after).reused).toBeGreaterThan(0)
  }, 480_000)

  it("reuses no verdict once crush's settings change, since every verdict rests on them as on the plugins", () => {
    // Arrange
    const { root } = recordedOf(needTests, needCalls, [], [needPlugin])
    writeFileSync(join(root, 'src/need.ts'), needLines.join('\n'))
    recordAt(root, [needPlugin])
    const keptReused = pluginVerdictsOf(recordAt(root, [needPlugin]).root).reused

    // Act
    recordAt(root, [needPlugin], { steps: false })

    // Assert
    expect({ keptReused: keptReused > 0, changedReused: pluginVerdictsOf(root).reused }).toEqual({ keptReused: true, changedReused: 0 })
  }, 480_000)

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

  it('records a project in one plain Vitest run, its phases inside it, starting no Vitest of its own', () => {
    // Arrange
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', "it('signs a positive', () => {", "  expect(sign(1)).toBe('positive')", '})', '']
    const { root } = recordedOf(testLines)
    const log = join(root, 'spawned.log')
    const hook = [
      "import { createRequire, syncBuiltinESMExports } from 'node:module'",
      "import { appendFileSync } from 'node:fs'",
      '',
      "const childProcess = createRequire(import.meta.url)('node:child_process')",
      "for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync']) {",
      '  const original = childProcess[name]',
      '  childProcess[name] = (command, ...rest) => {',
      `    appendFileSync(${JSON.stringify(log)}, String(command) + '\\n')`,
      '    return original(command, ...rest)',
      '  }',
      '}',
      'syncBuiltinESMExports()',
      '',
    ]
    writeFileSync(join(root, 'hook.mjs'), hook.join('\n'))
    writeFileSync(log, '')
    rmSync(join(root, '.crush'), { recursive: true, force: true })

    // Act
    spawnSync('vp', ['test', '--run', '--project', 'judge'], { cwd: root, encoding: 'utf8', timeout: recordMs, env: { ...process.env, NODE_OPTIONS: `--import ${join(root, 'hook.mjs')}` } })

    // Assert
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    const commands = readFileSync(log, 'utf8')
      .split('\n')
      .filter((line) => line === 'vp' || line.endsWith('/vp'))
    expect({ commands, isJudged: Boolean(run?.verdicts.length) }).toEqual({ commands: [], isJudged: true })
  }, 240_000)

  it('marks no test file stale right after a full record, so a partial record reruns only what its paths reach', () => {
    // Arrange
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', "it('signs a positive', () => {", "  expect(sign(1)).toBe('positive')", '})', '']

    // Act
    const { root } = recordedOf(testLines)

    // Assert
    const parts = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    const currentHashOf = (path: string): string | null => (existsSync(join(root, path)) ? hashOf(readFileSync(join(root, path), 'utf8')) : null)
    const testFiles = readCurrentOf(recordPathOf(root), getPlan).tests.map(({ path }) => path)
    expect({ parts: parts.length, stale: stalePartsOf({ parts, testFiles, hashOf: currentHashOf }) }).toEqual({ parts: 1, stale: [] })
  }, 240_000)

  it('plans the hidden custom-suffix test Vitest includes', () => {
    const hidden = 'src/.fixtures/sign.case.ts'
    const lines = ["import { expect, it } from 'vite-plus/test'", "import { sign } from '../sign.ts'", "it('signs', () => expect(sign(1)).toBe('positive'))"]
    const settings = { include: ['src/**/*.{test,case}.ts'], exclude: ['src/sign.test.ts'] }
    const { root, output } = recordedOf(lines, signLines, ['src/sign.test.ts'], [], settings, hidden)
    const result = readCurrentOf(recordPathOf(root), (record) => {
      const plan = getPlan(record)
      const tests = plan.tests.map(({ path }) => path)
      const sources = plan.files.map(({ path }) => path)
      return { tests, sources }
    })
    expect(result, output).toEqual({ tests: [hidden], sources: ['src/sign.ts'] })
  }, 240_000)

  it('judges a load-time site from fresh state in every module, so state an earlier run left in a module the source imports never hides its removal', () => {
    // Arrange
    const sourceLines = ["import { store } from './other.ts'", '', 'const bump = (): void => {', '  if (store.value === 0) store.value += 1', '}', '', 'bump()', '', 'export const value = (): number => store.value', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { value } from './sign.ts'", '', "it('counts one bump', () => {", '  expect(value()).toBe(1)', '})', '']
    const { root } = recordedOf(testLines, sourceLines, ['src/other.ts'])
    writeFileSync(join(root, 'src/other.ts'), 'export const store = { value: 0 }\n')
    rmSync(join(root, '.crush'), { recursive: true, force: true })

    // Act
    recordAt(root, [])

    // Assert
    using record = currentRecordOf(recordPathOf(root))
    const removal = getPlan(record)
      .files.flatMap(({ crushes }) => crushes)
      .find(({ code, forced }) => code === 'store.value === 0' && forced === false)
    const [run] = getJudged(record, { withHits: false })
    expect(run?.verdicts.find(({ key }) => key === removal?.key)?.status).toBe('caught')
  }, 240_000)

  it("judges every later test file a worker runs after one whose judging failed, so one file's failure never stops the rest", () => {
    // Arrange
    const root = mkdtempSync(join(tmpdir(), 'crush-cascade-'))
    roots.push(root)
    mkdirSync(join(root, 'src'))
    symlinkSync(join(crushRoot, 'node_modules'), join(root, 'node_modules'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'cascade', private: true, type: 'module' }))
    writeFileSync(join(root, 'src/sign.ts'), signLines.join('\n'))
    // The first file by name leaves a path no plan holds marked loaded, which fails its own judging.
    const failing = [
      "import { expect, it } from 'vite-plus/test'",
      `import { __m } from ${JSON.stringify(join(import.meta.dirname, '../counters.ts'))}`,
      "import { sign } from './sign.ts'",
      '',
      "it('marks a path no plan holds', () => {",
      "  __m('src/nowhere.ts')",
      "  expect(sign(1)).toBe('positive')",
      '})',
      '',
    ]
    const later = ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', "it('signs a positive', () => {", "  expect(sign(1)).toBe('positive')", '})', '']
    writeFileSync(join(root, 'src/a.test.ts'), failing.join('\n'))
    writeFileSync(join(root, 'src/b.test.ts'), later.join('\n'))
    const config = [
      "import { BaseSequencer } from 'vite-plus/test/node'",
      `import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(import.meta.dirname, 'plugin.ts'))}`,
      '',
      // Vitest takes a sequencer only as a class, which here runs the files in name order, so the failing one runs first.
      'class ByName extends BaseSequencer {',
      '  async sort(files) {',
      '    return files.toSorted((left, right) => left.moduleId.localeCompare(right.moduleId))',
      '  }',
      '}',
      '',
      "const projects = [judgeProject({ root: import.meta.dirname, include: ['src/**/*.test.ts'], entries: [] })]",
      // One worker runs both files, one after the other, as a shared worker does.
      'for (const project of projects) Object.assign(project.test, { maxWorkers: 1 })',
      '',
      'export default { test: { projects, sequence: { sequencer: ByName } } }',
      '',
    ]
    writeFileSync(join(root, 'vite.config.ts'), config.join('\n'))

    // Act
    spawnSync('vp', ['test', '--run', '--project', 'judge'], { cwd: root, encoding: 'utf8', timeout: recordMs })

    // Assert
    const judged = getJudged(currentRecordOf(recordPathOf(root)), { withHits: false }).find(({ file }) => file === 'src/b.test.ts')
    expect(Boolean(judged?.verdicts.length)).toBe(true)
  }, 240_000)

  it('writes a judged part for a test file that throws as it loads, so the joint check finds the part', () => {
    // Arrange
    // The source throws only in the judging pass, so the joint check loads the file and looks for its part.
    const sourceLines = [`import { state } from ${JSON.stringify(join(import.meta.dirname, '../counters.ts'))}`, '', "if (state.isCapturing) throw new Error('broken at load')", '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import './sign.ts'", '', "it('never runs', () => {", '  expect(1).toBe(1)', '})', '']

    // Act
    const { root, output } = recordedOf(testLines, sourceLines)

    // Assert
    const files = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false })).map(({ file }) => file)
    expect({ files, isMissing: output.includes('has no judged part') }, output).toEqual({ files: ['src/sign.test.ts'], isMissing: false })
  }, 120_000)

  it('reports a source unverified when its test file throws as it loads in the joint check, never as a quiet pass', () => {
    // Arrange
    const sourceLines = [`import { state } from ${JSON.stringify(join(import.meta.dirname, '../counters.ts'))}`, '', "if (!state.isCapturing) throw new Error('broken at load')", '', ...signLines]
    // A test reading only the type lets a crush fall, so the report states whether its collapse was verified.
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', "it('gives a string', () => {", "  expect(typeof sign(1)).toBe('string')", '})', '']

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('not yet verified, so the next run checks it'), output).toBe(true)
  }, 120_000)

  it('neither merges nor reports a run whose judging was refused', () => {
    // Arrange
    const testLines = [
      "import { writeFileSync } from 'node:fs'",
      "import { expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      "it('refuses the run as it judges', () => {",
      `  writeFileSync(${JSON.stringify(refusedMarkerOf('.crush'))}, '')`,
      "  expect(sign(1)).toBe('positive')",
      '})',
      '',
    ]

    // Act
    const { root, output } = recordedOf(testLines)

    // Assert
    const facts = { candidates: readCurrentOf(recordPathOf(root), getCandidates).length, merge: output.includes('no parts to merge'), report: output.includes('no parts to report') }
    expect(facts, output).toEqual({ candidates: 0, merge: true, report: true })
  }, 120_000)

  it('catches a site whose mutant leaves a test awaiting a promise that never settles, by the test running out of time, and finishes the record', () => {
    // Arrange
    const sourceLines = ['export const settled = (isOk: boolean): Promise<string> =>', '  new Promise((resolve) => {', "    if (isOk) resolve('done')", '  })', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { settled } from './sign.ts'", '', "it('settles', async () => {", "  expect(await settled(true)).toBe('done')", '})', '']

    // Act
    const { root, output, isFinished } = recordedOf(testLines, sourceLines)

    // Assert
    const [emptied] = verdictsMatching(root, ({ kind }) => kind === 'BlockStatement')
    expect({ isFinished, emptied: emptied?.status }, output).toEqual({ isFinished: true, emptied: 'caught' })
  }, 120_000)

  it('judges a site caught only by running out of time again on the next record, since such a catch depends on the machine', () => {
    // Arrange
    const sourceLines = ['export const settled = (isOk: boolean): Promise<string> =>', '  new Promise((resolve) => {', "    if (isOk) resolve('done')", '  })', '']
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { settled } from './sign.ts'", '', "it('settles', async () => {", "  expect(await settled(true)).toBe('done')", '})', '']
    const { root } = recordedOf(testLines, sourceLines)

    // Act
    recordAt(root, [])

    // Assert
    const [emptied] = verdictsMatching(root, ({ kind }) => kind === 'BlockStatement')
    expect({ status: emptied?.status, isReused: emptied?.isReused }).toEqual({ status: 'caught', isReused: false })
  }, 240_000)

  it('hands the runner its settings through Vitest rather than the environment, so no process a judged test spawns inherits them', () => {
    // Arrange
    const testLines = [
      "import { execFileSync } from 'node:child_process'",
      "import { appendFileSync } from 'node:fs'",
      "import { expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      "it('gives a string', () => {",
      "  const script = \"process.stdout.write(Object.keys(process.env).filter((key) => key.startsWith('CRUSH_')).sort().join(','))\"",
      "  appendFileSync('seen.txt', `${execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' })}|\\n`)",
      "  expect(typeof sign(1)).toBe('string')",
      '})',
      '',
    ]
    const { root } = recordedOf(testLines)
    writeFileSync(join(root, 'seen.txt'), '')

    // Act
    recordAt(root, [])

    // Assert
    const inherited = Object.keys(process.env)
      .filter((key) => key.startsWith('CRUSH_'))
      .sort()
      .join(',')
    const seen = new Set(readFileSync(join(root, 'seen.txt'), 'utf8').split('\n').filter(Boolean))
    expect([...seen]).toEqual([`${inherited}|`])
  }, 240_000)

  it('runs in a related judge only the test files that read a source the paths reach', () => {
    // Arrange
    const linesOf = (name: string, source: string, call: string): string[] => [
      "import { appendFileSync } from 'node:fs'",
      "import { expect, inject, it } from 'vite-plus/test'",
      `import { ${call} } from './${source}.ts'`,
      `it('reads ${source}', () => {`,
      `  appendFileSync('runs.txt', \`${name} \${inject('crushPhase')}\\n\`)`,
      `  expect(${call}(1)).toBeTruthy()`,
      '})',
      '',
    ]
    const otherSource = ['export const scale = (n: number): number => (n > 0 ? n * 2 : 1)', '']
    const others: [string, string][] = [
      ['src/other.ts', otherSource.join('\n')],
      ['src/b.test.ts', linesOf('b', 'other', 'scale').join('\n')],
    ]
    const { root } = recordedOf(linesOf('a', 'sign', 'sign'), signLines, others)
    writeFileSync(join(root, 'runs.txt'), '')
    writeFileSync(join(root, 'src/other.ts'), otherSource.join('\n').replace('n * 2', 'n * 3'))

    // Act
    spawnSync('vp', ['test', 'related', 'src/other.ts', '--run', '--project', 'judge'], { cwd: root, encoding: 'utf8', timeout: recordMs, maxBuffer: outputBytes })

    // Assert
    const runs = readFileSync(join(root, 'runs.txt'), 'utf8').split('\n')
    expect([...new Set(runs.filter((line) => line.endsWith(' judge')))]).toEqual(['b judge'])
  }, 360_000)

  it('reports in a related questions run only the sources the paths reach', () => {
    // Arrange
    const otherSource = ['export const scale = (n: number): number => (n > 0 ? n * 2 : 1)', '']
    const otherTest = ["import { expect, it } from 'vite-plus/test'", "import { scale } from './other.ts'", "it('scales', () => expect(scale(1)).toBeTruthy())", '']
    const others: [string, string][] = [
      ['src/other.ts', otherSource.join('\n')],
      ['src/b.test.ts', otherTest.join('\n')],
    ]
    const { root } = recordedOf(["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", "it('signs', () => expect(sign(1)).toBeTruthy())", ''], signLines, others)

    // Act
    const { stdout, stderr } = spawnSync('vp', ['test', 'related', 'src/other.ts', '--run', '--project', 'questions'], { cwd: root, encoding: 'utf8', timeout: recordMs, maxBuffer: outputBytes })

    // Assert
    const output = stdout + stderr
    expect({ isOtherShown: output.includes('report.test.ts > crush > src/other.ts'), isSignShown: output.includes('report.test.ts > crush > src/sign.ts') }).toEqual({ isOtherShown: true, isSignShown: false })
  }, 360_000)

  it('gives a second file the same verdicts when judging a related source another file reads', () => {
    // Arrange
    const phaseLine = (name: string): string => `  appendFileSync('runs.txt', \`${name} \${inject('crushPhase')}\\n\`)`
    const catcherLines = [
      "import { appendFileSync } from 'node:fs'",
      "import { describe, expect, inject, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      "import { other } from './other.ts'",
      '',
      // Each test sits in a describe of its own, so either is the other's backup, which a file's top-level tests never are for each other.
      "describe('positives', () => {",
      "  it('signs a positive', () => {",
      `  ${phaseLine('a')}`,
      "    expect([sign(1), other]).toEqual(['positive', 1])",
      '  })',
      '})',
      '',
      "describe('zeros', () => {",
      "  it('signs a zero', () => {",
      "    expect(sign(0)).toBe('other')",
      '  })',
      '})',
      '',
    ]
    const secondLines = [
      "import { appendFileSync } from 'node:fs'",
      "import { expect, inject, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      '',
      "it('signs both', () => {",
      phaseLine('z'),
      "  expect([sign(2), sign(-2)]).toEqual(['positive', 'other'])",
      '})',
      '',
    ]
    const { root } = recordedOf(catcherLines, signLines, ['src/other.ts'])
    writeFileSync(join(root, 'src/z.test.ts'), secondLines.join('\n'))
    recordAt(root, [])
    recordAt(root, [])
    const outcomeOf = ({ key, status, catcher, backup }: Verdict): Pick<Verdict, 'key' | 'status' | 'catcher' | 'backup'> => ({ key, status, catcher, backup })
    const verdictsOf = (): Pick<Verdict, 'key' | 'status' | 'catcher' | 'backup'>[] | undefined => {
      const parts = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
      return parts.find(({ file }) => file === 'src/z.test.ts')?.verdicts.map(outcomeOf)
    }
    const before = verdictsOf()
    writeFileSync(join(root, 'src/other.ts'), 'export const other = 1 // changed\n')
    writeFileSync(join(root, 'runs.txt'), '')

    // Act
    const { status } = spawnSync('vp', ['test', 'related', 'src/other.ts', '--run', '--project', 'judge'], {
      cwd: root,
      encoding: 'utf8',
      timeout: recordMs,
      maxBuffer: outputBytes,
    })

    // Assert
    expect(status).toBe(0)
    expect(verdictsOf()).toEqual(before)
  }, 360_000)

  it('reruns in the joint check only the tests that reach a candidate, as many as a file without the others would', () => {
    // Arrange
    const reaching = ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", "it('gives a string', () => expect(typeof sign(1)).toBe('string'))"]
    const unrelated = Array.from({ length: 5 }, (_, at) => `it('adds ${at}', () => expect(${at} + 1).toBe(${at + 1}))`)
    const verifyRerunsOf = (output: string): number => Number(output.match(/verify [\d.]+ s, (\d+) reruns/)?.[1])

    // Act
    const { output: alone } = recordedOf(reaching)
    const { output: beside } = recordedOf([...reaching, ...unrelated])

    // Assert
    expect({ beside: verifyRerunsOf(beside), isChecked: verifyRerunsOf(alone) > 0 }).toEqual({ beside: verifyRerunsOf(alone), isChecked: true })
  }, 240_000)

  it('reruns no test in the joint check of a file whose verdicts and candidates are as the last record left them', () => {
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", "it('gives a string', () => expect(typeof sign(1)).toBe('string'))"]
    const { root } = recordedOf(testLines)
    const { output } = recordAt(root, [])

    expect(readCurrentOf(recordPathOf(root), getCandidates).length).toBeGreaterThan(0)
    expect(output).toMatch(/verify [\d.]+ s, 0 reruns/)
  }, 240_000)

  it('runs no test of a judge after a whole record kept every part the last clean judge left, judging again once a test file changes', () => {
    // Arrange
    const runLine = "  appendFileSync('runs.txt', `${inject('crushPhase')}\\n`)"
    const testLines = [
      "import { appendFileSync } from 'node:fs'",
      "import { expect, inject, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      "it('gives a string', () => {",
      runLine,
      "  expect(typeof sign(1)).toBe('string')",
      '})',
      '',
    ]
    const { root } = recordedOf(testLines)
    const judgedRunsOf = (): number => {
      const runs = readFileSync(join(root, 'runs.txt'), 'utf8').split('\n')
      writeFileSync(join(root, 'runs.txt'), '')
      return runs.filter((phase) => phase === 'judge' || phase === 'verify').length
    }
    const recordOnly = (): void => {
      spawnSync('vp', ['test', '--run', '--project', 'record'], { cwd: root, encoding: 'utf8', timeout: recordMs, maxBuffer: outputBytes })
    }
    judgedRunsOf()

    // Act
    recordOnly()
    recordAt(root, [])
    const unchanged = judgedRunsOf()
    recordAt(root, [])
    const unrecorded = judgedRunsOf()
    writeFileSync(join(root, 'src/sign.test.ts'), [...testLines, "it('gives another string', () => expect(typeof sign(-1)).toBe('string'))", ''].join('\n'))
    recordOnly()
    recordAt(root, [])
    const changed = judgedRunsOf()

    // Assert
    expect({ unchanged, isUnrecordedJudged: unrecorded > 0, isChangedJudged: changed > 0 }).toEqual({ unchanged: 0, isUnrecordedJudged: true, isChangedJudged: true })
  }, 360_000)
})
