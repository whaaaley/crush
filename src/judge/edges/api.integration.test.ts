import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import { hashOf } from '../../record/record.operations.ts'
import { capturedCallsOf, countedOn, saveFindings, stateOf } from './api.ts'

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
    symlinkSync(join(import.meta.dirname, '../../../node_modules'), join(root, 'node_modules'))
    writeFileSync(join(root, 'package.json'), '{"name":"api","private":true,"type":"module"}')
    const plugin = JSON.stringify(join(import.meta.dirname, 'plugin.ts'))
    const config = [
      `import { judgeProject, questionsProject, recordProject } from ${plugin}`,
      'const projects = { judge: judgeProject, questions: questionsProject, record: recordProject }',
      "export default ({ mode }) => ({ test: { projects: [projects[mode]({ root: import.meta.dirname, include: ['src/*.test.ts'], entries: ['src/sign.ts'], steps: false })] } })",
    ]
    writeFileSync(join(root, 'vite.config.ts'), config.join('\n'))
    writeFileSync(join(root, 'src/sign.ts'), source)
    writeFileSync(join(root, 'src/sign.test.ts'), ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign.ts'", "it('signs a positive', () => expect(sign(1)).toBe('positive'))", ''].join('\n'))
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

  describe('saveFindings', () => {
    it("asks a plugin's saved finding as a question in the next questions run", { meta: { steps: 0 } }, () => {
      // Arrange
      const finding = { key: 'src/sign.ts:1', kind: 'throw' as const, file: 'src/sign.ts', line: 1, function: 'sign', input: '[0]', target: 'outside-plugin', sourceHash: hashOf(source) }

      // Act
      const error = saveFindings({ root, targets: ['outside-plugin'], findings: [finding] })
      const output = vp(['test', '--run', '--mode', 'questions', '--project', 'questions'])

      // Assert
      expect({ error, isAsked: output.includes('explore|src/sign.ts') }).toEqual({ error: null, isAsked: true })
    })
  })
})
