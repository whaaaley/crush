import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { itemAt } from '../../utils/lookup.ts'

// A scratch project crush records, its config naming this checkout's plugin and its packages linked from this checkout.
const checkout = join(import.meta.dirname, '../../..')
const sideId = 'side|src/a.ts|sign|0|n > 0'

const source = ['export const sign = (n: number): number => {', '  if (n > 0) return 1', '  return 0', '}', ''].join('\n')

const config = [
  "import { defineConfig } from 'vite-plus'",
  `import { judgeProject, questionsProject, recordProject } from ${JSON.stringify(join(checkout, 'src/judge/edges/plugin.ts'))}`,
  '',
  "const include = ['src/**/*.test.ts']",
  '',
  'export default defineConfig({ test: { projects: [judgeProject, questionsProject, recordProject].map((factory) => factory({ root: import.meta.dirname, include, entries: ["src/a.ts"] })) } })',
  '',
].join('\n')

const testsOf = (cases: string[]): string => ["import { expect, it } from 'vite-plus/test'", "import { sign } from './a.ts'", '', ...cases, ''].join('\n')

const positive = "it('a positive number gives one', () => expect(sign(1)).toBe(1))"
const zero = `it('zero gives zero', { meta: { answers: '${sideId}' } }, () => expect(sign(0)).toBe(0))`
const three = (meta: string): string => `it('three gives one', { meta: { ${meta} } }, () => expect(sign(3)).toBe(1))`

type Recorded = { log: string; ids: string[] }

// Matches an `id:` line of the report's question annotations, capturing the id.
const questionIdLinePattern = /^\s*id: (.+)$/gm

// Judges the project, then reads its open questions.
const record = (root: string, tests: string): Recorded => {
  writeFileSync(join(root, 'src/a.test.ts'), tests)
  const phases = ['judge', 'questions']
  // A failing report test writes its annotations to stderr, so both streams are kept.
  const log = phases
    .map((project) => {
      const { stdout, stderr } = spawnSync('vp', ['test', '--run', '--project', project], { cwd: root, encoding: 'utf8' })
      return stdout + stderr
    })
    .join('\n')
  // The report annotates each open question with its id, on a line of its own.
  return { log, ids: [...log.matchAll(questionIdLinePattern)].map((match) => itemAt(match, 1)) }
}

// Each step judges the scratch project and reads its questions.
describe('All Answer Tests', { timeout: 300_000 }, () => {
  let root = ''

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'crush-answers-'))
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src/a.ts'), source)
    writeFileSync(join(root, 'vite.config.ts'), config)
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'answers', private: true, type: 'module' }))
    symlinkSync(join(checkout, 'node_modules'), join(root, 'node_modules'))
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('asks for the side of a fork no test takes', () => {
    expect(record(root, testsOf([positive])).ids).toContain(sideId)
  })

  it('closes a question once a test answering it takes its side, reporting no problem with the answer', () => {
    // Act
    const { log, ids } = record(root, testsOf([positive, zero]))

    // Assert
    expect([ids.includes(sideId), log.includes(`answers ${sideId}, but`)]).toEqual([false, false])
  })

  it('reads a list of answers as each id answered, closing the asked one and naming the one crush never asks', () => {
    // Arrange
    const unasked = 'tell|src/a.ts|sign|0|n > 99'
    const listing = `it('zero gives zero', { meta: { answers: ['${sideId}', '${unasked}'] } }, () => expect(sign(0)).toBe(0))`

    // Act
    const { log, ids } = record(root, testsOf([positive, listing]))

    // Assert
    expect({ isSideOpen: ids.includes(sideId), isUnaskedNamed: log.includes(`answers ${unasked}, but names no question crush asks`) }).toEqual({ isSideOpen: false, isUnaskedNamed: true })
  })

  it('reports a test naming a question whose code it never reaches', () => {
    expect(record(root, testsOf([positive, zero, three(`answers: '${sideId}'`)])).log).toContain(`src/a.test.ts::three gives one answers ${sideId}, but does not reach the code it answers for`)
  })

  it('asks to remove an answering test that holds nothing up', () => {
    expect(record(root, testsOf([positive, zero, three(`answers: '${sideId}'`)])).ids).toContain('test|src/a.test.ts||0|three gives one')
  })

  it('reads a justification under a fork whose own justification went stale as still open', () => {
    // Arrange
    const staleBasis = '0'.repeat(64)
    const justifies = [sideId, 'tell|src/a.ts|sign|0|n > 0'].map((id) => ({ id, basis: staleBasis, reason: 'pinned elsewhere' }))
    const tests = ["import { describe, expect, it } from 'vite-plus/test'", "import { sign } from './a.ts'", '', `describe('sign', { meta: { justifies: ${JSON.stringify(justifies)} } }, () => {`, `  ${positive}`, '})', ''].join('\n')

    // Act
    const { log } = record(root, tests)

    // Assert
    expect(log).not.toContain('justifies a question no longer open')
  })

  it('accepts a justification inside code an open question asks to remove, and keeps it once that question closes', () => {
    // Arrange
    const insideId = 'tell|src/a.ts|sign|0|n > 0'
    const testsWith = (justifies: { id: string; basis: string; reason: string }[]): string =>
      ["import { describe, expect, it } from 'vite-plus/test'", "import { sign } from './a.ts'", '', `describe('sign', { meta: { justifies: ${JSON.stringify(justifies)} } }, () => {`, `  ${positive}`, '})', ''].join('\n')
    const inside = { id: insideId, basis: 'refresh', reason: 'pinned elsewhere' }

    // Act
    const covered = record(root, testsWith([inside]))
    const written = readFileSync(join(root, 'src/a.test.ts'), 'utf8')
    const closed = record(root, testsWith([inside, { id: sideId, basis: 'refresh', reason: 'never zero' }]))

    // Assert
    expect({ isSideOpen: covered.ids.includes(sideId), isUnaccepted: written.includes('refresh'), isRemoved: covered.log.includes('so remove') }).toEqual({ isSideOpen: true, isUnaccepted: false, isRemoved: false })
    // The report prints the reason of each justification it accepted.
    expect(['reason: pinned elsewhere', 'reason: never zero', 'so remove'].map((text) => closed.log.includes(text))).toEqual([true, true, false])
  })

  it('leaves a justification standing when another is added beside it', () => {
    // Arrange
    const testsWith = (...justifies: { id: string; basis: string; reason: string }[]): string =>
      [
        "import { describe, expect, it } from 'vite-plus/test'",
        "import { sign } from './a.ts'",
        `describe('sign', { meta: { justifies: ${JSON.stringify(justifies)} } }, () => {`,
        `  ${positive}`,
        // Vitest sends its updates on a timer, so a test this slow is running while one goes out.
        "  it('waits, then gives one', async () => { await new Promise((resolve) => setTimeout(resolve, 400)); expect(sign(2)).toBe(1) })",
        '})',
        '',
      ].join('\n')
    const inside = { id: 'tell|src/a.ts|sign|0|n > 0', basis: 'refresh', reason: 'pinned elsewhere' }

    // Act
    record(root, testsWith(inside))
    const [basis = ''] = readFileSync(join(root, 'src/a.test.ts'), 'utf8').match(/[0-9a-f]{64}/) ?? []
    const { log } = record(root, testsWith({ ...inside, basis }, { id: sideId, basis: 'refresh', reason: 'never zero' }))

    // Assert
    expect(basis).toHaveLength(64)
    expect(['reason: pinned elsewhere', 'reason: never zero', 'its basis changed'].map((text) => log.includes(text))).toEqual([true, true, false])
  })

  it('keeps an answering test that holds nothing up once it gives a reason', () => {
    expect(record(root, testsOf([positive, zero, three(`answers: '${sideId}', keeps: 'pins a second positive input'`)])).ids).not.toContain('test|src/a.test.ts||0|three gives one')
  })
})
