import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { expect, it } from 'vite-plus/test'

// Matches the consumer setup's fenced block in a language, capturing its body.
const fencedPattern = (language: string): RegExp => new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\\n\`\`\``)

// Matches the first `vp run <task> [path]` a next line names, capturing the task and its path as the shell reads it.
const nextCommandPattern = /^next: .*?`vp run ([\w:]+)(?: ([^`]+))?`/m

it('runs the command each printed next line names, from record through a related record', () => {
  const root = mkdtempSync(join(tmpdir(), 'crush-hints-'))
  const crush = join(import.meta.dirname, '../../..')
  const setup = readFileSync(join(crush, 'references/consumer-setup.md'), 'utf8')
  const [, config = ''] = fencedPattern('ts').exec(setup) ?? []
  const [, scripts = '{}'] = fencedPattern('json').exec(setup) ?? []
  const run = (task: string, path: string | undefined): { status: number | null; output: string } => {
    const { status, stdout, stderr, error } = spawnSync('sh', ['-c', path ? `vp run ${task} ${path}` : `vp run ${task}`], { cwd: root, encoding: 'utf8', timeout: 60_000 })
    expect(error).toBeUndefined()
    return { status, output: stdout + stderr }
  }
  const nextOf = (output: string): { task: string; path: string | undefined } => {
    const [, task = '', path] = nextCommandPattern.exec(output) ?? []
    return { task, path }
  }

  try {
    mkdirSync(join(root, 'src'))
    mkdirSync(join(root, 'node_modules'))
    for (const entry of readdirSync(join(crush, 'node_modules'))) symlinkSync(join(crush, 'node_modules', entry), join(root, 'node_modules', entry))
    mkdirSync(join(root, 'node_modules/@whaaaley'))
    symlinkSync(crush, join(root, 'node_modules/@whaaaley/crush'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module', scripts: z.record(z.string(), z.string()).parse(JSON.parse(scripts)) }))
    const consumerConfig = config
      .replace("['src/index.ts']", "['src/sign file.ts']")
      .replace('const options = { root: import.meta.dirname, include, entries }', 'const options = { root: import.meta.dirname, include, entries, steps: false }')
    writeFileSync(join(root, 'vite.config.ts'), consumerConfig)
    writeFileSync(join(root, 'src/sign file.ts'), 'export const sign = (value: number): string => (value > 0 ? "positive" : "other")\n')
    writeFileSync(join(root, 'src/index.test.ts'), ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign file.ts'", "it('signs a positive number', () => {", '  expect(sign(1)).toBe("positive")', '})'].join('\n'))

    const recorded = run('record', undefined)
    expect(recorded.status, recorded.output).toBe(0)
    const toJudge = nextOf(recorded.output)
    expect(toJudge.task).toBe('judge')

    const judged = run(toJudge.task, toJudge.path)
    expect(judged.status, judged.output).toBe(0)
    const toQuestions = nextOf(judged.output)
    expect(toQuestions.task).toBe('questions')

    const questions = run(toQuestions.task, toQuestions.path)
    const toRecord = nextOf(questions.output)
    expect(toRecord).toEqual({ task: 'record:related', path: "'src/sign file.ts'" })

    const related = run(toRecord.task, toRecord.path)
    expect(related.status, related.output).toBe(0)
    const toRelatedJudge = nextOf(related.output)
    expect(toRelatedJudge).toEqual({ task: 'judge:related', path: "'src/sign file.ts'" })

    const relatedJudged = run(toRelatedJudge.task, toRelatedJudge.path)
    expect(relatedJudged.status, relatedJudged.output).toBe(0)
    const toRelatedQuestions = nextOf(relatedJudged.output)
    expect(toRelatedQuestions).toEqual({ task: 'questions:related', path: "'src/sign file.ts'" })

    const relatedQuestions = run(toRelatedQuestions.task, toRelatedQuestions.path)
    expect(nextOf(relatedQuestions.output)).toEqual({ task: 'record:related', path: "'src/sign file.ts'" })

    // The done state names the redundant judge, which no state of this project reaches, so its command runs here directly.
    const redundant = run('judge:redundant', undefined)
    expect(redundant.status, redundant.output).toBe(0)

    writeFileSync(join(root, 'src/index.test.ts'), ["import { expect, it } from 'vite-plus/test'", "import { sign } from './sign file.ts'", "it('signs a positive number', () => {", '  expect(sign(1)).toBe("other")', '})'].join('\n'))
    const failed = run('record', undefined)
    const toRetry = nextOf(failed.output)
    expect(toRetry).toEqual({ task: 'record', path: undefined })
    const retried = run(toRetry.task, toRetry.path)
    expect(retried.output).toContain('next: step 1 of 3, record:')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}, 240_000)
