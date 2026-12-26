import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { type PlannedSite, plannedSitesOf, readCurrentOf } from '../../record/edges/record.testing.ts'
import { mergedOf } from '../judge.operations.ts'
import { recordPathOf } from './vitest.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

const crushRoot = join(import.meta.dirname, '../../..')
const fixture = join(import.meta.dirname, '../fixtures/hooks')
const phases = ['judge', 'questions']

// Matches one question the report annotates: its file, its line, and the first line of its id.
// The record keeps no questions, which the report builds and only annotates, so the test reads them from the report's output.
export const askedPattern = /\d+\. (\S+):(\d+) {2}.*\n\s+id: (([^|]+)\|.+)/g

type Asked = { id: string; kind: string; file: string; line: number }

describe('All Runner Tests', () => {
  const signals: (NodeJS.Signals | null)[] = []
  let asked: Asked[] = []

  beforeAll(() => {
    rmSync(join(fixture, '.crush'), { recursive: true, force: true })
    for (const phase of phases) {
      const args = ['test', '--run', '--root', fixture, '--config', join(fixture, 'vitest.config.ts'), '--project', phase]
      const { signal, stdout, stderr } = spawnSync('vp', args, { cwd: crushRoot, encoding: 'utf8', timeout: 120_000, killSignal: 'SIGKILL' })
      signals.push(signal)
      // A phase killed for hanging prints no report, which the first test reports as the failure.
      if (phase === 'questions') asked = [...`${stdout}${stderr}`.matchAll(askedPattern)].map(([, file = '', line = '', id = '', kind = '']) => ({ id, kind, file, line: Number(line) }))
    }
  }, 600_000)

  it('finishes every phase, since a rerun runs afterEach and leaves no fake timers behind', () => {
    expect(signals).toEqual([null, null])
  })

  it('judges code only beforeAll runs by rerunning it, so its mutant is caught rather than unreached or survived', () => {
    expect(asked.filter(({ file, line }) => file === 'hooks.ts' && line === 2)).toEqual([])
  })

  it('credits code an afterAll beside the tests runs to those tests, so it is reached', () => {
    expect(asked.filter(({ file, kind, line }) => file === 'hooks.ts' && kind === 'reach' && line === 11)).toEqual([])
  })

  it('reads a site only a test failing its unforced rerun reaches as unreached, never caught by that failure, so its function asks whether any input calls it', () => {
    expect(asked.filter(({ file, line }) => file === 'hooks.ts' && line === 13).map(({ kind }) => kind)).toEqual(['call'])
  })

  it('reruns plain a test whose own body reached a site its beforeAll also reached, when that beforeAll cannot run twice', () => {
    expect(asked.filter(({ file, kind, line }) => file === 'hooks.ts' && kind === 'reach' && line === 15)).toEqual([])
  })

  it('asks of each identical handler on its own line, only whether any input calls the one no test runs', () => {
    expect(asked.filter(({ file, line }) => file === 'hooks.ts' && (line === 7 || line === 8)).map(({ kind, line }) => [kind, line])).toEqual([['call', 8]])
  })

  // One worker loads every test file, and a.check.ts loads the lists first without telling them apart, so the catch needs the lists loaded again for kept.check.ts.
  // Two workers for three coordinators leave one spare, which can run ahead of a judging coordinator in its worker.
  describe.each([1, 2])('code a module runs as it loads, with --maxWorkers=%i', (workers) => {
    const loading = join(import.meta.dirname, '../fixtures/load-filter')
    let statuses: string[] = []

    beforeAll(() => {
      rmSync(join(loading, '.crush'), { recursive: true, force: true })
      const args = ['test', '--run', '--root', loading, '--config', join(loading, 'vitest.config.ts'), '--project', 'judge', `--maxWorkers=${workers}`]
      spawnSync('vp', args, { cwd: crushRoot, timeout: 120_000, killSignal: 'SIGKILL' })
      const { runs, planned } = readCurrentOf(recordPathOf(loading), (record) => ({ runs: getJudged(record, { withHits: false }).map(({ verdicts }) => verdicts), planned: plannedSitesOf(record) }))
      statuses = [...mergedOf(runs)].flatMap(([key, { status }]) => {
        const site = planned.get(key)
        return site?.kind === 'callback' ? [status] : []
      })
    }, 300_000)

    it('catches each filter callback forced true and forced false while the module loads, when a test reads what the filter kept', () => {
      expect(statuses).toEqual(Array.from({ length: 8 }, () => 'caught'))
    })
  })

  describe('state a mutant corrupts', () => {
    const stack = join(import.meta.dirname, '../fixtures/stack')
    let statusOf = new Map<string, string>()
    let sites = new Map<string, PlannedSite>()

    const statusesOf = (matches: (site: PlannedSite) => boolean): string[] => {
      return [...statusOf].flatMap(([key, status]) => {
        const site = sites.get(key)
        return site && matches(site) ? [status] : []
      })
    }

    beforeAll(() => {
      rmSync(join(stack, '.crush'), { recursive: true, force: true })
      const args = ['test', '--run', '--root', stack, '--config', join(stack, 'vitest.config.ts'), '--project', 'judge']
      spawnSync('vp', args, { cwd: crushRoot, timeout: 120_000, killSignal: 'SIGKILL' })
      const { runs, planned } = readCurrentOf(recordPathOf(stack), (record) => ({ runs: getJudged(record, { withHits: false }).map(({ verdicts }) => verdicts), planned: plannedSitesOf(record) }))
      sites = planned
      statusOf = new Map([...mergedOf(runs)].map(([key, { status }]) => [key, status]))
    }, 300_000)

    it('judges a site after a mutant left the module state broken in fresh state, as a plain mutated run would', () => {
      const judgedAfter = statusesOf(({ kind, file, owner }) => kind === 'ArithmeticOperator' && file === 'stack.ts' && owner === 'depth')
      expect(judgedAfter).toEqual(['survived'])
    })

    it('judges the mutant that broke the state by one fresh run of the whole file with it forced', () => {
      const breaker = statusesOf(({ kind, file, owner }) => kind === 'BlockStatement' && file === 'stack.ts' && owner === 'leave')
      expect(breaker).toEqual(['survived'])
    })

    it('reruns a test under suite hooks inside them, so a mutant only the suite state tells apart is caught', () => {
      const boundary = statusesOf(({ kind, file, owner, code, replacement }) => kind === 'EqualityOperator' && file === 'stack.ts' && owner === 'label' && code === 'n > 1' && replacement === '(n >= 1)')
      expect(boundary).toEqual(['caught'])
    })

    it('leaves no site unjudged', () => {
      expect([...statusOf.values()].filter((status) => status === 'unjudged')).toEqual([])
    })
  })
})
