import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { getCandidates } from '../../record/edges/merge.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { getPlan } from '../../record/edges/plan.db.ts'
import { currentRecordOf, readCurrentOf } from '../../record/edges/record.testing.ts'
import { getVerified } from '../../record/edges/verified.db.ts'
import { pointKeyOf } from '../judge.operations.ts'
import { recordPathOf } from './vitest.ts'
import { crushRoot, recordAt, recordedOf, recordMs, roots, signLines, type Verdict, verdictsMatching } from './record.projects.testing.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: code that runs as a module loads', () => {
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

  it('keeps a failing load entry for a test file that throws while it loads, so its part never reads as one with no tests', () => {
    // Arrange
    const testLines = ["import { it } from 'vite-plus/test'", "import { sign } from './sign.ts'", '', "throw new Error('cannot load')", '', "it('signs', () => sign(1))", '']

    // Act
    const { root } = recordedOf(testLines)

    // Assert
    const [run] = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(run?.tests.map(({ key, passed, failure }) => ({ key, passed, failure }))).toEqual([{ key: '["src/sign.test.ts",null]', passed: false, failure: 'cannot load' }])
  }, 120_000)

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
})
