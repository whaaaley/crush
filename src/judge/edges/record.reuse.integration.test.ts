import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { getCandidates } from '../../record/edges/merge.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { getPlan } from '../../record/edges/plan.db.ts'
import { currentRecordOf, readCurrentOf } from '../../record/edges/record.testing.ts'
import { recordPathOf } from './vitest.ts'
import { outputBytes, recordAt, recordedOf, recordMs, signLines, type Verdict } from './record.projects.testing.ts'
import type { ForkPlugin } from '../../forks/forks.schema.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: reused verdicts', () => {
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
    "  expect(() => double(undefined)).toThrow('missing')",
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
