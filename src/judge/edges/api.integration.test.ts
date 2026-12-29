import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { hashOf } from '../../record/record.operations.ts'
import { capturedCallsOf, countedOn, encodedValueOf, plannedSourcesOf, reachGraphOf, saveFindings, stateOf } from './api.ts'

const source = 'export const sign = (value: number): string => (value > 0 ? "positive" : "other")\n'
let root = ''

const vp = (args: string[]): string => {
  const { stdout, stderr } = spawnSync('vp', args, { cwd: root, encoding: 'utf8', timeout: 120_000 })
  return stdout + stderr
}

describe('All Api Tests', () => {
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'crush-api-'))
    mkdirSync(join(root, 'src'))
    // A real folder of links lets a plugin install its coordinator here without writing into crush's own modules.
    const modules = join(import.meta.dirname, '../../../node_modules')
    mkdirSync(join(root, 'node_modules'))
    for (const entry of readdirSync(modules)) symlinkSync(join(modules, entry), join(root, 'node_modules', entry))
    writeFileSync(join(root, 'package.json'), '{"name":"api","private":true,"type":"module"}')
    const plugin = JSON.stringify(join(import.meta.dirname, 'plugin.ts'))
    const config = [
      `import { judgeProject, pluginProject, questionsProject, recordProject } from ${plugin}`,
      "const fuzz = (options) => pluginProject({ ...options, name: 'fuzz', coordinator: 'node_modules/crush-fuzz/coordinator.test.ts', metaKey: 'fuzzes' })",
      'const projects = { judge: judgeProject, questions: questionsProject, record: recordProject, fuzz }',
      "export default ({ mode }) => ({ test: { projects: [projects[mode]({ root: import.meta.dirname, include: ['src/*.test.ts'], entries: ['src/sign.ts'], steps: false })] } })",
    ]
    writeFileSync(join(root, 'vite.config.ts'), config.join('\n'))
    writeFileSync(join(root, 'src/sign.ts'), source)
    writeFileSync(join(root, 'src/sign.test.ts'), ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", "it('signs a positive', () => expect(sign(1)).toBe('positive'))", ''].join('\n'))
    writeFileSync(join(root, 'src/sign.property.test.ts'), ["import { it } from 'vite-plus/test'", "it('fuzzes sign', { meta: { fuzzes: 'sign' } }, () => {})", ''].join('\n'))
    vp(['test', '--run', '--mode', 'judge', '--project', 'judge'])
  }, 240_000)

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  describe('capturedCallsOf', () => {
    it('reads the calls the baseline made to an export', { meta: { steps: 0 } }, () => {
      // Act
      const { data: calls, error } = capturedCallsOf(root)

      // Assert
      expect({ error, args: calls?.map(({ args }) => args) }).toEqual({ error: null, args: [[1]] })
    })
  })

  describe('plannedSourcesOf', () => {
    it('reads the code each source was instrumented with, by its path and source hash', { meta: { steps: 0 } }, () => {
      // Arrange
      const { data: planned, error } = plannedSourcesOf(root)
      const sign = planned?.find(({ path }) => path === 'src/sign.ts')
      const probeRoot = mkdtempSync(join(tmpdir(), 'crush-api-probe-'))
      writeFileSync(join(probeRoot, 'planned.ts'), sign?.code ?? '')
      const probe = [
        `import { state } from ${JSON.stringify(join(import.meta.dirname, '../counters.ts'))}`,
        "import { sign } from './planned.ts'",
        'const started = state.ticks',
        'const signed = sign(1)',
        'console.log(JSON.stringify({ signed, isCounted: state.ticks > started }))',
        '',
      ]
      writeFileSync(join(probeRoot, 'probe.ts'), probe.join('\n'))

      // Act
      const { stdout } = spawnSync('node', ['probe.ts'], { cwd: probeRoot, encoding: 'utf8', timeout: 60_000 })
      rmSync(probeRoot, { recursive: true, force: true })

      // Assert
      const ran: unknown = JSON.parse(stdout || 'null')
      expect({ error, path: sign?.path, hash: sign?.hash, ran }).toEqual({ error: null, path: 'src/sign.ts', hash: hashOf(source), ran: { signed: 'positive', isCounted: true } })
    })
  })

  describe('reachGraphOf', () => {
    it("reads the record's reach graph, with the export the test reaches", { meta: { steps: 0 } }, () => {
      // Act
      const { data: graph, error } = reachGraphOf(root)

      // Assert
      const fileOf = new Map(graph?.nodes.map(({ key, file }) => [key, file]))
      const crossings = graph?.edges.filter(({ fromKey, toKey }) => fileOf.get(fromKey) === 'src/sign.test.ts' && fileOf.get(toKey) === 'src/sign.ts')
      expect({ error, isTestReachingSign: Boolean(crossings?.length) }).toEqual({ error: null, isTestReachingSign: true })
    })
  })

  describe('encodedValueOf', () => {
    it('prints a value as a finding input, tagging what JSON cannot hold', { meta: { steps: 0 } }, () => {
      expect(encodedValueOf([{ n: 100 }, 1n, undefined])).toBe('[{"n":100},{"$crush":"bigint","value":"1"},{"$crush":"undefined"}]')
    })
  })

  describe('countedOn', () => {
    it("runs a plugin's call on counters of its own and answers what it returned", { meta: { steps: 0 } }, () => {
      // Arrange
      const counted = countedOn(stateOf())

      // Act
      const { data, error, isPastLimit } = counted(new Map(), () => 'positive', 0)

      // Assert
      expect({ data, error, isPastLimit }).toEqual({ data: 'positive', error: null, isPastLimit: false })
    })
  })

  describe('pluginProject', () => {
    it("runs a plugin's coordinator against the record, under the plugin's own mode", { meta: { steps: 0 }, timeout: 120_000 }, () => {
      // Arrange
      const api = JSON.stringify(join(import.meta.dirname, 'api.ts'))
      const coordinator = [
        "import { expect, it } from 'vite-plus/test'",
        `import { capturedCallsOf, countedOn, counters } from ${api}`,
        "import { sign } from '../../src/sign.ts'",
        "it('reads the baseline calls', () => expect(capturedCallsOf(process.cwd()).data?.map(({ args }) => args)).toEqual([[1]]))",
        'it("runs a call on the counters the instrumented code ticks", () => {',
        '  const counts = new Map()',
        '  const { data, ticks } = countedOn(counters)(counts, () => sign(-1), 0)',
        "  expect([data, ticks > 0, counts.size > 0]).toEqual(['other', true, true])",
        '})',
        "it('loads the test files declaring its meta key without running them', ({ crushLoadedTestFiles }) => {",
        '  const loaded = crushLoadedTestFiles?.map(({ file, tests }) => [file, tests.map(({ name, meta }) => [name, meta.fuzzes])])',
        "  expect(loaded).toEqual([['src/sign.property.test.ts', [['fuzzes sign', 'sign']]]])",
        '})',
        '',
      ]
      mkdirSync(join(root, 'node_modules/crush-fuzz'))
      writeFileSync(join(root, 'node_modules/crush-fuzz/coordinator.test.ts'), coordinator.join('\n'))

      // Act
      const { status, stdout } = spawnSync('vp', ['test', '--run', '--mode', 'fuzz', '--project', 'fuzz', '--reporter', 'verbose'], { cwd: root, encoding: 'utf8', timeout: 120_000 })

      // Assert
      const coordinatorTests = ['reads the baseline calls', 'runs a call on the counters the instrumented code ticks', 'loads the test files declaring its meta key without running them']
      const ran = { status, isCoordinatorRun: coordinatorTests.every((name) => stdout.includes(name)), isSignTestRun: stdout.includes('signs a positive') }
      expect(ran).toEqual({ status: 0, isCoordinatorRun: true, isSignTestRun: false })
    })
  })

  describe('saveFindings', () => {
    it("asks a plugin's saved finding as a question in the next questions run", { meta: { steps: 0 }, timeout: 120_000 }, () => {
      // Arrange
      const finding = { key: 'src/sign.ts:1', kind: 'throw' as const, file: 'src/sign.ts', line: 1, function: 'sign', input: '[0]', target: 'outside-plugin', sourceHash: hashOf(source) }

      // Act
      const error = saveFindings({ root, plugin: 'outside', targets: ['outside-plugin'], findings: [finding] })
      const output = vp(['test', '--run', '--mode', 'questions', '--project', 'questions'])

      // Assert
      expect({ error, isAsked: output.includes('finding|src/sign.ts') }).toEqual({ error: null, isAsked: true })
    })
  })
})
