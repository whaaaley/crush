import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { recordPathOf } from './vitest.ts'
import { outputBytes, recordAt, recordedOf, recordMs, signLines, verdictsMatching } from './record.projects.testing.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: the report', () => {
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

  it('asks no no-split question of a loop test a call takes both ways', () => {
    // Arrange
    const source = ['export const count = (items: number[]): number => {', '  let total = 0', '  for (const item of items) total += item', '  while (total > 100) total -= 100', '  return total', '}', '']
    const tests = ["import { expect, it } from 'vite-plus/test'", "import { count } from './sign.ts'", "it('counts', () => expect(count([60, 70])).toBe(30))", '']

    // Act
    const { output } = recordedOf(tests, source)

    // Assert
    expect(output).not.toContain('no-split|')
  }, 240_000)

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
})
