import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { getExportCalls } from '../../record/edges/calls.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { getPlan } from '../../record/edges/plan.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { recordPathOf } from './vitest.ts'
import { recordAt, recordedOf, signLines, verdictsMatching } from './record.projects.testing.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: verdicts', () => {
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
})
