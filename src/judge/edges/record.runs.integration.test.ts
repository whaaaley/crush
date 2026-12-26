import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { getCandidates } from '../../record/edges/merge.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { getPlan } from '../../record/edges/plan.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { hashOf } from '../../record/record.operations.ts'
import { stalePartsOf } from '../judge.operations.ts'
import { recordPathOf, refusedMarkerOf } from './vitest.ts'
import { outputBytes, recordAt, recordedOf, recordMs, signLines } from './record.projects.testing.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: runs', () => {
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
})
