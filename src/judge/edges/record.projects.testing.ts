import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { type PlannedSite, plannedSitesOf, readCurrentOf } from '../../record/edges/record.testing.ts'
import { recordPathOf } from './vitest.ts'
import type { ForkPlugin } from '../../forks/forks.schema.ts'

export type Verdict = ReturnType<typeof getJudged>[number]['verdicts'][number]

export const verdictsMatching = (root: string, matches: (site: PlannedSite) => boolean): Verdict[] => {
  return readCurrentOf(recordPathOf(root), (record) => {
    const [run] = getJudged(record, { withHits: false })
    const sites = plannedSitesOf(record)
    return (run?.verdicts ?? []).filter(({ key }) => {
      const site = sites.get(key)
      return site !== undefined && matches(site)
    })
  })
}

export const crushRoot = join(import.meta.dirname, '../../..')
export const roots: string[] = []

// The one source a recorded project holds unless a test names its own.
export const signLines = ["export const sign = (n: number): string => (n > 0 ? 'positive' : 'other')", '']

// A record stopped after `recordMs`, so one that never finishes fails its test rather than hanging the suite, and its printed output may run to megabytes.
export const recordMs = 90_000
export const outputBytes = 64 * 1024 * 1024

// Records the project at `root` with the fork plugins and any other command project settings given, rewriting its config, with what the run printed and whether it finished.
export const recordAt = (root: string, forks: readonly ForkPlugin[], settings: object = {}): { root: string; output: string; isFinished: boolean } => {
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
export const recordedOf = (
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
