import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { getExportCalls } from '../../record/edges/calls.db.ts'
import { getWorking } from '../../record/edges/markers.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { getVerified } from '../../record/edges/verified.db.ts'
import { recordPathOf } from './vitest.ts'

it('records one baseline before judgment and reads questions without running tests', () => {
  const root = mkdtempSync(join(tmpdir(), 'crush-commands-'))
  const plugin = join(import.meta.dirname, 'plugin.ts')
  const recordPath = recordPathOf(root)
  const run = (command: string): { status: number | null; output: string } => {
    const { status, stdout, stderr, error } = spawnSync('vp', ['test', '--run', '--mode', command, '--project', command], { cwd: root, encoding: 'utf8', timeout: 30_000 })
    expect(error).toBeUndefined()
    return { status, output: stdout + stderr }
  }
  const parts = (): ReturnType<typeof getJudged> => readCurrentOf(recordPath, (record) => getJudged(record, { withHits: true }))
  const calls = (): ReturnType<typeof getExportCalls> => readCurrentOf(recordPath, (record) => getExportCalls(record))

  try {
    mkdirSync(join(root, 'src'))
    symlinkSync(join(import.meta.dirname, '../../../node_modules'), join(root, 'node_modules'))
    writeFileSync(join(root, 'package.json'), '{"name":"commands","private":true,"type":"module"}')
    writeFileSync(
      join(root, 'vite.config.ts'),
      [
        `import { judgeProject, questionsProject, recordProject, stressesProject } from ${JSON.stringify(plugin)}`,
        'const projects = { judge: judgeProject, questions: questionsProject, record: recordProject, stresses: stressesProject }',
        `const reporters = { judge: [[${JSON.stringify(join(import.meta.dirname, 'completion.reporter.ts'))}, { timings: true }]], record: [[${JSON.stringify(join(import.meta.dirname, 'completion.reporter.ts'))}, { timings: true }]] }`,
        "export default ({mode}) => ({ test: { reporters: reporters[mode] ?? ['default'], projects: [projects[mode]({ root: import.meta.dirname, include: ['src/*.test.ts'], entries: ['src/sign.ts'], steps: false })] } })",
      ].join('\n'),
    )
    writeFileSync(join(root, 'src/sign.ts'), 'export const sign = (value: number): string => value > 0 ? "positive" : "other"\n')
    writeFileSync(
      join(root, 'src/sign.test.ts'),
      [
        "import { appendFileSync } from 'node:fs'",
        "import { DatabaseSync } from 'node:sqlite'",
        "import { fileURLToPath } from 'node:url'",
        "import { expect, inject, it } from 'vite-plus/test'",
        "import { sign } from './sign.ts'",
        "it('checks a positive number', () => {",
        "  appendFileSync(new URL('../runs', import.meta.url), 'run\\n')",
        "  if (inject('crushPhase') === 'record') {",
        "    using db = new DatabaseSync(fileURLToPath(new URL('../.crush/record.db', import.meta.url)), { readOnly: true })",
        "    expect(db.prepare('select count(*) as n from working').get()?.n).toBe(1)",
        '  }',
        "  expect(sign(1)).toBe('positive')",
        '})',
      ].join('\n'),
    )

    const recorded = run('record')
    expect(recorded.status, recorded.output).toBe(0)
    expect(recorded.output.match(/^record done .*baseline [\d.]+ s .*record\.db writes [\d.]+ s .*verdicts reused 0, judged 0/gm)).toHaveLength(1)
    expect(readFileSync(join(root, 'runs'), 'utf8')).toBe('run\n')
    expect(readCurrentOf(recordPath, getWorking)).toEqual([])
    const baseline = parts()
    expect(baseline.flatMap(({ hits }) => hits).length).toBeGreaterThan(0)
    expect(baseline.flatMap(({ verdicts }) => verdicts)).toEqual([])
    const captured = calls()
    expect(captured.length).toBeGreaterThan(0)

    const judged = run('judge')
    expect(judged.status, judged.output).toBe(0)
    expect(judged.output.match(/^judge done .*cached plan [\d.]+ s, 1 reused .*judge [\d.]+ s, \d+ reruns, [\d.]+ reruns\/site .*merge .*verify .*record\.db writes .*verdicts reused 0, judged [1-9]\d*/gm)).toHaveLength(1)
    const verdicts = parts().flatMap(({ verdicts }) => verdicts)
    expect(verdicts.length).toBeGreaterThan(0)
    expect(judged.output).toContain(`verdicts reused 0, judged ${verdicts.length}`)
    const checked = readCurrentOf(recordPath, getVerified)
    expect(checked.map(({ file }) => file)).toEqual(['src/sign.test.ts'])
    expect(calls()).toEqual(captured)
    const warm = run('judge')
    expect(warm.status, warm.output).toBe(0)
    expect(warm.output.match(/verdicts reused [1-9]\d*, judged \d+/g)).toHaveLength(1)
    const runs = readFileSync(join(root, 'runs'), 'utf8')
    const saved = readFileSync(recordPath)

    const questions = run('questions')
    expect(questions.output).toContain('questions open in src/sign.ts')

    const stresses = run('stresses')
    expect(stresses.status, stresses.output).toBe(0)
    expect(stresses.output).toMatch(/forkMutants: \d+ cases, \d+\/\d+ caught/)
    expect(readFileSync(join(root, 'runs'), 'utf8')).toBe(runs)
    expect(readFileSync(recordPath)).toEqual(saved)

    rmSync(recordPath)
    const cold = run('judge')
    expect(cold.status, cold.output).toBe(0)
    const coldParts = parts()
    expect(coldParts.flatMap(({ hits }) => hits).length).toBeGreaterThan(0)
    expect(coldParts.flatMap(({ verdicts }) => verdicts).length).toBe(verdicts.length)
    expect(calls().length).toBeGreaterThan(0)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}, 120_000)
