import type { StatementSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { describe, expect, it } from 'vite-plus/test'
import type { ExportCallInput } from '../../capture/capture.schema.ts'
import type { ReachNode } from '../../graph/unused/unused.ts'
import type { CrushInput, PlanFileInput } from '../../instrument/instrument.schema.ts'
import type { Candidate, Hold, Judged } from '../../judge/judge.schema.ts'
import { itemAt } from '../../utils/lookup.ts'
import { getExportCalls } from './calls.db.ts'
import { setHolds } from './holds.db.ts'
import { setCandidates } from './merge.db.ts'
import { getJudgedNullable, setJudged } from './parts.db.ts'
import { type PlanCode, setPlan, setPlanCodes } from './plan.db.ts'
import { setReachChanges } from './reach.db.ts'
import { type SiteVerdict, setSiteVerdicts } from './site-verdicts.db.ts'
import { memoryPath, openRecord, type Record } from './record.db.ts'
import { setVerified } from './verified.db.ts'

// The calls of a prepared statement that run it against the record.
const runs: ReadonlySet<string | symbol> = new Set(['run', 'all', 'get', 'iterate'])

type Counted = { record: Record; count: () => number }

// A fresh record whose connection counts every statement it runs, so a write's count shows whether it grows with its rows.
const countedOf = (prepared?: (text: string) => void): Counted => {
  const opened = openRecord(memoryPath)
  let statements = 0
  const statementOf = (statement: StatementSync): StatementSync => {
    return new Proxy(statement, {
      get: (target, name): unknown => {
        const value: unknown = Reflect.get(target, name)
        if (typeof value !== 'function') return value
        return (...args: unknown[]): unknown => {
          if (runs.has(name)) statements += 1
          return Reflect.apply(value, target, args)
        }
      },
    })
  }
  const client = new Proxy(opened.$client, {
    get: (target, name): unknown => {
      if (name === 'prepare') {
        return (text: string): StatementSync => {
          prepared?.(text)
          return statementOf(target.prepare(text))
        }
      }
      const value: unknown = Reflect.get(target, name)
      if (typeof value !== 'function') return value
      return (...args: unknown[]): unknown => {
        if (name === 'exec') statements += 1
        return Reflect.apply(value, target, args)
      }
    },
  })
  const record = Object.assign(drizzle({ client }), { [Symbol.dispose]: () => opened.$client.close() })
  return { record, count: () => statements }
}

// The statements one write runs on a record `arrange` has readied for `rows` rows.
const statementsOf = (rows: number, arrange: (record: Record, rows: number) => void, write: (record: Record, rows: number) => void): number => {
  const { record, count } = countedOf()
  using _record = record
  arrange(record, rows)
  const before = count()
  write(record, rows)
  return count() - before
}

const keysOf = (rows: number, prefix: string): string[] => Array.from({ length: rows }, (_, at) => `${prefix}${at}`)

const crushOf = (key: string, point: number): CrushInput => ({
  key,
  crush: 'force-fork',
  decision: 'd',
  side: 'true',
  point,
  start: 0,
  end: 4,
  forced: true,
  skips: false,
  owner: 'f',
  code: 'a',
  edits: [{ start: 0, end: 1, text: '' }],
  dedents: [{ start: 0, end: 1, by: 2 }],
  line: 2,
})

// One source with `rows` of every planned list: points, switches, crushes and units.
const plannedOf = (rows: number): PlanFileInput[] => [
  {
    path: 'a.ts',
    hash: 'h',
    points: keysOf(rows, 'd').map((decision, index) => ({ index, decision, kind: 'if' })),
    switches: keysOf(rows, 's').map((key, index) => ({ index, key, mutator: 'ConditionalExpression', owner: 'f', code: 'a', replacement: 'b', start: 0, line: 1 })),
    crushes: keysOf(rows, 'k').map((key, index) => crushOf(key, index)),
    units: keysOf(rows, 'u').map((name, index) => ({ index, name, hash: 'h' })),
    left: { excluded: 0, overlap: 0 },
  },
]

const testsOf = (rows: number): { path: string; hash: string; units: never[] }[] => keysOf(rows, 't').map((path) => ({ path: `${path}.test.ts`, hash: 'h', units: [] }))

// A plan of `rows` switch sites, the sites every later write names.
const planOf = (record: Record, rows: number): void => setPlan(record, plannedOf(rows), [])

// One test file's part with `rows` of every list it writes, each test catching its own site.
const judgedOf = (rows: number, ns: number): Judged => {
  const tests = keysOf(rows, 'x.test.ts::t')
  return {
    file: 'x.test.ts',
    hash: 'h',
    tests: tests.map((key) => ({ key, passed: true, failure: null, steps: 1, ticks: 2, ns, answers: [], keeps: null, statedSteps: null, stepsReason: null, isSteady: true })),
    hits: tests.map((testKey, at) => ({ siteKey: `s${at}`, side: 'true' as const, testKey })),
    entered: tests.map((testKey, at) => ({ unit: `a.ts#f${at}`, testKey })),
    verdicts: tests.map((catcher, at) => ({ key: `s${at}`, status: 'caught' as const, catcher, backup: null, reruns: 1, basis: 'b', reads: { generation: 1, count: 0 }, isReused: false, deferred: null, answered: [] })),
    reads: keysOf(rows, 'r').map((path) => ({ path, hash: 'h' })),
    reused: 0,
    rerunFailing: [],
    passes: keysOf(rows, 's').map((siteKey) => ({ siteKey, side: 'true' as const, passes: 1 })),
    outside: keysOf(rows, 'o'),
    changed: keysOf(rows, 'c'),
    assignees: [],
    sequence: { generation: 1, units: keysOf(rows, 'u') },
    failure: null,
  }
}

const judgeOf = (record: Record, rows: number): void => {
  planOf(record, rows)
  setJudged(record, judgedOf(rows, 1))
}

const nodeOf = (key: string): ReachNode => ({ key, file: 'a.ts', kind: 'file', name: key, line: 1, parsed: true, ask: 'none', alongside: '', onlyTests: '', sharedTests: '', unnamedTests: '', patternTests: '' })

const edgesOf = (keys: string[]): { fromKey: string; toKey: string }[] => keys.slice(1).map((toKey, at) => ({ fromKey: itemAt(keys, at), toKey }))

const codesOf = (rows: number): PlanCode[] => keysOf(rows, 'p').map((path) => ({ path, hash: 'h', code: 'c' }))

const candidatesOf = (rows: number): Candidate[] => keysOf(rows, 'k').map((key) => ({ key, point: 0, forced: true, start: 0, edits: [{ start: 0, end: 1 }] }))

const holdsOf = (rows: number): Hold[] => keysOf(rows, 'k').map((key) => ({ key, basis: 'b', tests: ['t'] }))

// `rows` calls, each made inside the one before, each with one step at a planned point.
const callsOf = (rows: number): ExportCallInput[] => {
  return keysOf(rows, 'd').map((decision, at) => ({
    exportKey: 'a.ts#f',
    testKey: 'x.test.ts::t0',
    parent: at ? at - 1 : null,
    depth: at,
    args: [at],
    outcome: 'returned',
    result: at,
    thrownAt: null,
    steps: [{ step: at + 1, siteKey: JSON.stringify(['a.ts', decision]), side: 'true', passes: 1 }],
    isPathCut: false,
  }))
}

// Each list write with the record it needs readied and the write itself, each at a given row count.
// A site's one verdict as the once-per-site judge saves it, from a part's verdict of the same site.
const siteVerdictOf = ({ key, status, catcher, backup, reruns, basis }: Judged['verdicts'][number]): SiteVerdict => {
  const unread = { owner: 'x.test.ts', readUnits: [], readsHash: '', isReused: false, isBackupSearched: false }
  return { key, status, catcher, backup, reruns, basis, ...unread }
}

const writes: { name: string; arrange: (record: Record, rows: number) => void; write: (record: Record, rows: number) => void }[] = [
  { name: 'setPlan', arrange: (): void => {}, write: (record, rows) => setPlan(record, plannedOf(rows), testsOf(rows)) },
  { name: 'setPlanCodes', arrange: (): void => {}, write: (record, rows) => setPlanCodes(record, 'k', codesOf(rows)) },
  { name: 'setSiteVerdicts', arrange: planOf, write: (record, rows) => setSiteVerdicts(record, judgedOf(rows, 1).verdicts.map(siteVerdictOf)) },
  { name: 'setJudged', arrange: planOf, write: (record, rows) => setJudged(record, judgedOf(rows, 1)) },
  { name: 'setJudged of an unchanged part', arrange: judgeOf, write: (record, rows) => setJudged(record, judgedOf(rows, 2)) },
  // oxlint-disable-next-line no-void -- the row's type wants no answer.
  { name: 'setVerified', arrange: judgeOf, write: (record, rows) => void setVerified(record, { file: 'x.test.ts', candidates: 'c', dropped: keysOf(rows, 's').map((key, at) => ({ key, tests: [`x.test.ts::t${at}`] })) }) },
  { name: 'setCandidates', arrange: planOf, write: (record, rows) => setCandidates(record, candidatesOf(rows), 'b') },
  { name: 'setHolds', arrange: planOf, write: (record, rows) => setHolds(record, holdsOf(rows)) },
  {
    name: 'setReachChanges',
    arrange: (record, rows) => setReachChanges(record, { removedNodes: [], savedNodes: keysOf(rows, 'old').map(nodeOf), removedEdges: [], addedEdges: edgesOf(keysOf(rows, 'old')) }),
    write: (record, rows) => setReachChanges(record, { removedNodes: keysOf(rows, 'old'), savedNodes: keysOf(rows, 'new').map(nodeOf), removedEdges: edgesOf(keysOf(rows, 'old')), addedEdges: edgesOf(keysOf(rows, 'new')) }),
  },
  { name: 'setJudged with captured calls', arrange: planOf, write: (record, rows) => setJudged(record, judgedOf(rows, 1), { calls: callsOf(rows), clearVerification: true }) },
]

describe('list writes', () => {
  it('clears existing capture without allocating call ids for an empty replacement', () => {
    const queries: string[] = []
    const counted = countedOf((text) => {
      if (text.includes('"export_calls"') || text.includes('"export_call_steps"')) queries.push(text)
    })
    using record = counted.record
    planOf(record, 1)
    setJudged(record, judgedOf(1, 1), { calls: callsOf(1), clearVerification: false })
    expect(getExportCalls(record)).toHaveLength(1)
    queries.length = 0

    setJudged(record, judgedOf(1, 2), { calls: [], clearVerification: false })

    expect(queries).toEqual([expect.stringMatching(/^delete from "export_call_steps"/), expect.stringMatching(/^delete from "export_calls"/)])
    expect(getExportCalls(record)).toEqual([])
  })

  it('resolves the part and captured steps with one site lookup', () => {
    let reads = 0
    const counted = countedOf((text) => {
      if (text.includes('from "sites"')) reads += 1
    })
    using record = counted.record
    planOf(record, 10)
    reads = 0

    setJudged(record, judgedOf(10, 1), { calls: callsOf(10), clearVerification: false })

    expect(reads).toBe(1)
  })

  it('uses one more insert when hold tests cross 32,766 parameters', () => {
    const arrange = (record: Record): void => planOf(record, 1)
    const write = (record: Record, rows: number): void => setHolds(record, [{ key: 'k0', basis: 'b', tests: keysOf(rows, 't') }])
    const atLimit = statementsOf(16_383, arrange, write)
    const aboveLimit = statementsOf(16_384, arrange, write)
    expect(aboveLimit).toBe(atLimit + 1)
  })

  for (const { name, arrange, write } of writes) {
    it(`${name} runs as many statements for 1,000 rows as for 10, since each table takes its rows in one insert`, () => {
      expect(statementsOf(1000, arrange, write)).toBe(statementsOf(10, arrange, write))
    })
  }
})

it('limits a prior part lookup to its referenced sites', () => {
  const queries: string[] = []
  const counted = countedOf((text) => {
    if (text.includes('from "sites"')) queries.push(text)
  })
  using record = counted.record
  judgeOf(record, 10)
  queries.length = 0

  expect(getJudgedNullable(record, 'missing.test.ts')).toBeUndefined()
  expect(queries).toEqual([])

  expect(getJudgedNullable(record, 'x.test.ts')?.verdicts).toHaveLength(10)
  expect(queries).toEqual([expect.stringContaining('where "sites"."id" in')])
})
