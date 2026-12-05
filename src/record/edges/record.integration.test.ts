import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import { candidateEdits, candidates, hits, holds, holdTests, testRuns, verdicts, verifiedDrops, verifiedDropTests, working } from '../../crush.tables.ts'
import type { Clock } from '../../utils/retry.ts'
import { safe } from '../../utils/safe.ts'
import { clearWorking, marked, settled, StillWorking } from './markers.db.ts'
import { passEnded, PassRunning, setPassEnded } from './passes.db.ts'
import { getHolds, setHolds } from './holds.db.ts'
import { getCandidates, getMergeBasis, setCandidates } from './merge.db.ts'
import { clearFileFailure, getHottestSides, getJudged, getJudgedNullable, getNextGeneration, getPartStampNullable, getPartIsAllReusedNullable, getReadSequences, getSlowestTests, setFileFailure, setJudged } from './parts.db.ts'
import { clearGoneTestFiles } from './parts.edges.ts'
import { getPlan, getPlanCodesNullable, setPlan, setPlanCodes } from './plan.db.ts'
import { getReachEdges, getReachNodes, setReachChanges } from './reach.db.ts'
import { memoryPath, openCurrentRecord, openRecord, type Record, recordVersion } from './record.db.ts'
import { getCheckedCandidatesNullable, getVerified, setVerified } from './verified.db.ts'
import type { ReachNode } from '../../graph/unused/unused.ts'
import { encodeReachKey } from '../../graph/symbols/keys.ts'
import type { CrushInput, SwitchInput } from '../../instrument/instrument.schema.ts'
import type { Judged } from '../../judge/judge.schema.ts'

const folderOf = (): string => mkdtempSync(join(tmpdir(), 'crush-record-db-'))

const recordOf = (): Record => openRecord(memoryPath)

const crushOf = (key: string, point: number): CrushInput => ({ key, crush: 'force-fork', decision: 'd', side: 'true', point, start: 0, end: 4, forced: true, skips: false, owner: 'f', code: 'a', edits: [], dedents: [], line: 2 })

const switchOf = (key: string, index: number): SwitchInput => ({ index, key, mutator: 'ConditionalExpression', owner: 'f', code: 'a', replacement: 'b', start: 0, line: 1 })

// One source with a fork point in `a.ts`, a switch `s` and crushes `k` and `l`, the sites the parts below name.
const source = { path: 'a.ts', hash: 'h', points: [{ index: 0, decision: 'd', kind: 'if' }], switches: [switchOf('s', 0)], crushes: [crushOf('k', 0), crushOf('l', 0)], units: [], left: { excluded: 0, overlap: 0 } }
const planned = [source]

const testOf = (key: string): Judged['tests'][number] => ({ key, passed: true, failure: null, steps: 1, ticks: 2, ns: 3, answers: ['q'], keeps: null, statedSteps: 1, stepsReason: 'walks a tree', isSteady: true })

const verdictOf = (file: string): Judged['verdicts'][number] => ({
  key: 's',
  status: 'caught' as const,
  catcher: `${file}::t`,
  backup: null,
  reruns: 1,
  basis: 'b',
  reads: { generation: 1, count: 1 },
  isReused: false,
  deferred: null,
})

const judgedOf = (file: string, hash: string): Judged => ({
  file,
  hash,
  tests: [testOf(`${file}::t`)],
  hits: [{ siteKey: '["a.ts","d"]', side: 'false' as const, testKey: `${file}::t` }],
  entered: [{ unit: 'a.ts#f', testKey: `${file}::t` }],
  verdicts: [verdictOf(file)],
  reads: [],
  reused: 0,
  rerunFailing: [],
  passes: [{ siteKey: '["a.ts","d"]', side: 'false' as const, passes: 3 }],
  outside: ['src/a/edges/io.ts'],
  changed: ['a.ts'],
  assignees: [],
  sequence: { generation: 1, units: ['a.ts#'] },
  failure: null,
  properties: [],
})

describe('openCurrentRecord', () => {
  it('refuses and rebuilds a version 36 record from before multiline IDs', () => {
    const path = join(folderOf(), 'record.db')
    {
      using old = new DatabaseSync(path)
      old.exec("create table meta (version text primary key, created_at integer not null); insert into meta values ('36', 0); create table old_plan (key text);")
    }

    expect(openCurrentRecord(path).error?.message).toContain(`is version 36, not version ${recordVersion}`)
    {
      using rebuilt = openRecord(path)
      expect(getReachNodes(rebuilt)).toEqual([])
    }

    using rebuilt = new DatabaseSync(path)
    expect(rebuilt.prepare("select name from sqlite_schema where name = 'old_plan'").get()).toBeUndefined()
  })

  it('rebuilds version 43 without collapse or stress history', () => {
    const path = join(folderOf(), 'record.db')
    {
      using old = new DatabaseSync(path)
      old.exec(`
        create table meta (version text primary key, created_at integer not null);
        insert into meta values ('43', 0);
        create table collapsed (path text primary key, source text not null);
        create table stress_runs (id integer primary key, created_at integer not null);
        create table stress_rows (run integer not null references stress_runs(id), name text not null);
      `)
    }

    expect(openCurrentRecord(path).error?.message).toContain(`is version 43, not version ${recordVersion}`)
    using rebuilt = openRecord(path)
    expect(rebuilt.$client.prepare("select name from sqlite_schema where name in ('collapsed', 'stress_runs', 'stress_rows')").all()).toEqual([])
  })

  // The refusal reads the version stored in a file on disk, so an in-memory record has no older version to refuse.
  it('refuses a record of another version, naming it, rather than judging without one', () => {
    // Arrange
    const path = join(folderOf(), 'record.db')
    {
      using old = new DatabaseSync(path)
      old.exec("create table meta (version text primary key, created_at integer not null); insert into meta values ('4', 0)")
    }

    // Act
    const { error } = openCurrentRecord(path)

    // Assert
    expect(error?.message).toBe(`the record at ${path} is version 4, not version ${recordVersion}; \`vp run record\` rebuilds it`)
  })

  // A version 20 record holds load-time verdicts whose fresh-run answers its basis never read, so it must be judged again.
  it('refuses a version 20 record, judged before a fresh run read into its verdicts', () => {
    // Arrange
    const path = join(folderOf(), 'record.db')
    {
      using old = new DatabaseSync(path)
      old.exec("create table meta (version text primary key, created_at integer not null); insert into meta values ('20', 0)")
    }

    // Act
    const { error } = openCurrentRecord(path)

    // Assert
    expect(error?.message.startsWith(`the record at ${path} is version 20`)).toBe(true)
  })

  // A version 21 record holds catches a suite hook failing without any mutant made, so it must be judged again.
  it('refuses a version 21 record, judged before a baseline-broken suite stopped counting as a catch', () => {
    // Arrange
    const path = join(folderOf(), 'record.db')
    {
      using old = new DatabaseSync(path)
      old.exec("create table meta (version text primary key, created_at integer not null); insert into meta values ('21', 0)")
    }

    // Act
    const { error } = openCurrentRecord(path)

    // Assert
    expect(error?.message.startsWith(`the record at ${path} is version 21`)).toBe(true)
  })

  // The refusal is of a file that is not there, so an in-memory record, which always exists, has nothing to refuse.
  it('refuses a missing record', () => {
    const path = join(folderOf(), 'record.db')
    expect(openCurrentRecord(path).error?.message).toBe(`the record at ${path} is missing, not version ${recordVersion}; \`vp run record\` rebuilds it`)
  })
})

describe('setPlanCodes', () => {
  it('answers the instrumented code kept under the plan key asked for', () => {
    // Arrange
    const record = recordOf()
    const codes = [{ path: 'a.ts', hash: 'h', code: 'a()' }]
    setPlanCodes(record, 'k', codes)

    // Act
    const kept = getPlanCodesNullable(record, 'k')

    // Assert
    expect(kept).toEqual(codes)
  })

  it('answers none under another key, so a changed project plans again', () => {
    // Arrange
    const record = recordOf()
    setPlanCodes(record, 'k', [{ path: 'a.ts', hash: 'h', code: 'a()' }])

    // Act
    const kept = getPlanCodesNullable(record, 'other')

    // Assert
    expect(kept).toBeNull()
  })

  it('replaces the code kept for an earlier plan, so a removed file leaves no code behind', () => {
    // Arrange
    const record = recordOf()
    setPlanCodes(record, 'k', [
      { path: 'a.ts', hash: 'h', code: 'a()' },
      { path: 'b.ts', hash: 'h', code: 'b()' },
    ])

    // Act
    setPlanCodes(record, 'l', [{ path: 'a.ts', hash: 'i', code: 'a2()' }])

    // Assert
    expect({ before: getPlanCodesNullable(record, 'k'), now: getPlanCodesNullable(record, 'l') }).toEqual({ before: null, now: [{ path: 'a.ts', hash: 'i', code: 'a2()' }] })
  })
})

describe('setPlan', () => {
  it('reads back the plan it wrote, every list in its planned order', () => {
    // Arrange
    const record = recordOf()
    const plan = {
      files: [
        {
          path: 'b.ts',
          hash: 'h',
          points: [
            { index: 1, decision: 'd', kind: 'if' },
            { index: 0, decision: 'e', kind: 'while' },
          ],
          switches: [],
          crushes: [
            {
              ...crushOf('k', 1),
              forced: 'once' as const,
              edits: [
                { start: 3, end: 4, text: '' },
                { start: 0, end: 1, text: 'x' },
              ],
              dedents: [{ start: 0, end: 4, by: 2 }],
            },
          ],
          units: [],
          left: { excluded: 2, overlap: 1 },
        },
        {
          path: 'a.ts',
          hash: 'i',
          points: [],
          switches: [switchOf('s', 0)],
          crushes: [{ ...crushOf('l', 0), forced: false }],
          units: [
            { index: 0, name: '', hash: 'u0' },
            { index: 1, name: 'f', hash: 'u1' },
          ],
          left: { excluded: 0, overlap: 3 },
        },
      ],
      tests: [{ path: 'a.test.ts', hash: 't', units: [{ index: 2, name: '', hash: 'u2' }] }],
    }

    // Act
    setPlan(record, plan.files, plan.tests)
    setPlan(record, plan.files, plan.tests)

    // Assert
    expect(getPlan(record)).toEqual(plan)
    for (const file of plan.files) {
      for (const crush of file.crushes) {
        crush.edits = []
        crush.dedents = []
      }
    }
    expect(getPlan(record, { withRewrites: false })).toEqual(plan)
  })

  it('drops the hits and verdicts of a site the plan no longer names, and keeps the rest', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'h'))

    // Act
    setPlan(record, [{ ...source, points: [], switches: [switchOf('s', 0)] }], [])

    // Assert
    const [part] = getJudged(record, { withHits: true })
    expect([part?.hits.length, part?.verdicts.map(({ key }) => key)]).toEqual([0, ['s']])
  })

  it('deletes a dropped site hits itself, since no foreign key cascades them', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const judged = judgedOf('a.test.ts', 'h')
    setJudged(record, { ...judged, hits: [...judged.hits, { siteKey: 's', side: 'reached', testKey: 'a.test.ts::t' }] })

    // Act
    setPlan(record, [{ ...source, points: [] }], [])

    // Assert
    expect(record.select({ side: hits.side }).from(hits).all()).toEqual([{ side: 'reached' }])
  })

  it('drops the verdicts, joint-check drops, candidates and holds of a crush the plan no longer names, rather than refusing the plan', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const judged = judgedOf('a.test.ts', 'h')
    setJudged(record, { ...judged, verdicts: [...judged.verdicts, { ...verdictOf('a.test.ts'), key: 'k' }] })
    expect(setVerified(record, { file: 'a.test.ts', candidates: 'c', dropped: [{ key: 'k', tests: ['a.test.ts::t'] }] })).toBeNull()
    setCandidates(record, [{ key: 'k', point: 0, forced: true, start: 0, edits: [{ start: 0, end: 4 }] }], 'basis')
    setHolds(record, [{ key: 'k', basis: 'h', tests: ['a.test.ts::t'] }])

    // Act
    setPlan(record, [{ ...source, crushes: [crushOf('l', 0)] }], [])

    // Assert
    const rows = [candidates, candidateEdits, holds, holdTests, verifiedDrops, verifiedDropTests].map((table) => record.select().from(table).all().length)
    expect({ rows, verdicts: getJudgedNullable(record, 'a.test.ts')?.verdicts.map(({ key }) => key) }).toEqual({ rows: [0, 0, 0, 0, 0, 0], verdicts: ['s'] })
  })

  it('refuses two switches of one key', () => {
    expect(() => setPlan(recordOf(), [{ ...source, switches: [switchOf('s', 0), switchOf('s', 1)] }], [])).toThrow()
  })

  it('refuses two crushes of one key', () => {
    expect(() => setPlan(recordOf(), [{ ...source, crushes: [crushOf('k', 0), crushOf('k', 0)] }], [])).toThrow()
  })

  it('refuses two points of one source on one counter', () => {
    expect(() => {
      return setPlan(
        recordOf(),
        [
          {
            ...source,
            points: [
              { index: 0, decision: 'd', kind: 'if' },
              { index: 0, decision: 'e', kind: 'if' },
            ],
          },
        ],
        [],
      )
    }).toThrow()
  })

  it('refuses a point kind, mutator, crush or crush side outside its shared list', () => {
    const plans = [
      [{ ...source, points: [{ index: 0, decision: 'd', kind: 'unknown' }] }],
      [{ ...source, switches: [{ ...switchOf('s', 0), mutator: 'unknown' }] }],
      [{ ...source, crushes: [{ ...crushOf('k', 0), crush: 'unknown' }] }],
      [{ ...source, crushes: [{ ...crushOf('k', 0), side: 'unknown' }] }],
    ]
    expect(plans.filter((plan) => !safe(() => setPlan(recordOf(), plan, [])).error)).toEqual([])
  })
})

describe('getReadSequences', () => {
  it('keeps a generation a reused verdict still reads, drops one none reads, and numbers the next run past them', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const part = judgedOf('a.test.ts', 'a')
    setJudged(record, { ...part, sequence: { generation: 1, units: ['a.ts#'] } })
    setJudged(record, { ...part, verdicts: [{ ...verdictOf('a.test.ts'), reads: { generation: 2, count: 2 } }], sequence: { generation: 2, units: ['a.ts#', 'a.ts#f'] } })

    // Act
    setJudged(record, { ...part, verdicts: [{ ...verdictOf('a.test.ts'), reads: { generation: 2, count: 2 }, isReused: true }], sequence: { generation: 3, units: ['b.ts#'] } })

    // Assert
    expect([[...getReadSequences(record, 'a.test.ts')], getNextGeneration(record, 'a.test.ts')]).toEqual([
      [
        [2, ['a.ts#', 'a.ts#f']],
        [3, ['b.ts#']],
      ],
      4,
    ])
  })
})

describe('setJudged', () => {
  it('keeps the assignment a part was judged under, replacing it when an unchanged part is written again under another', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), assignees: [{ source: 'a.ts', assignee: 'a.test.ts' }] })

    // Act
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), assignees: [{ source: 'a.ts', assignee: 'b.test.ts' }] })

    // Assert
    const [part] = getJudged(record, { withHits: false })
    expect(part?.assignees).toEqual([{ source: 'a.ts', assignee: 'b.test.ts' }])
  })

  it('reads one test file part alone, leaving every other file of the record unread', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'))
    setJudged(record, judgedOf('b.test.ts', 'b'))

    // Act
    const part = getJudgedNullable(record, 'b.test.ts')

    // Assert
    expect([part?.file, part?.tests.map(({ key }) => key), part?.verdicts.map(({ catcher }) => catcher)]).toEqual(['b.test.ts', ['b.test.ts::t'], ['b.test.ts::t']])
  })

  it('replaces a file part whole and reads parts in path order', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])

    // Act
    setJudged(record, judgedOf('b.test.ts', 'old'))
    setJudged(record, judgedOf('b.test.ts', 'new'))
    setJudged(record, judgedOf('a.test.ts', 'a'))

    // Assert
    expect(getJudged(record, { withHits: true })).toEqual([judgedOf('a.test.ts', 'a'), judgedOf('b.test.ts', 'new')])
  })

  it('keeps the properties a part declares and why its file failed outside its tests', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const judged = { ...judgedOf('a.test.ts', 'a'), properties: ['p', 'q'] }

    // Act
    setJudged(record, judged)
    setFileFailure(record, 'a.test.ts', 'verify hook')

    // Assert
    expect(getJudged(record, { withHits: false }).map(({ properties, failure }) => [properties, failure])).toEqual([[['p', 'q'], 'verify hook']])
  })

  it('keeps the first failure a record found when a later phase rewrites the part, until its judging reruns the file', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), failure: 'judge hook' })

    // Act
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), failure: 'owed hook' })
    const kept = getJudged(record, { withHits: false }).map(({ failure }) => failure)
    clearFileFailure(record, 'a.test.ts', false)
    const afterFilteredRun = getJudged(record, { withHits: false }).map(({ failure }) => failure)
    clearFileFailure(record, 'a.test.ts', true)

    // Assert
    expect([kept, afterFilteredRun, getJudged(record, { withHits: false }).map(({ failure }) => failure)]).toEqual([['judge hook'], ['judge hook'], [null]])
  })

  it('holds a property two tests declare once', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])

    // Act
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), properties: ['p', 'p'] })

    // Assert
    expect(getJudged(record, { withHits: false }).map(({ properties }) => properties)).toEqual([['p']])
  })

  it('rewrites the declared properties of an unchanged part when a declaration goes', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), properties: ['p'] })

    // Act
    setJudged(record, judgedOf('a.test.ts', 'a'))

    // Assert
    expect(getJudged(record, { withHits: false }).map(({ properties }) => properties)).toEqual([[]])
  })

  it('keeps the test runs of a part whose tests, hits and verdicts are unchanged, writing only its new timings', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const part = judgedOf('a.test.ts', 'h')
    const judged: Judged = { ...part, hits: [...part.hits, { siteKey: '["a.ts","d"]', side: 'true', testKey: 'a.test.ts::t' }] }
    setJudged(record, judged)
    // A later file's rows sit above this one's, so a rewrite of this part would number its test runs anew.
    setJudged(record, judgedOf('b.test.ts', 'h'))
    const kept = record.select({ id: testRuns.id }).from(testRuns).all()

    const timed = [{ ...testOf('a.test.ts::t'), ns: 9 }]

    // Act
    setJudged(record, { ...judged, tests: timed, reused: 1, hits: judged.hits.toReversed() })

    // Assert
    expect({ tests: record.select({ id: testRuns.id }).from(testRuns).all(), parts: getJudged(record, { withHits: true }) }).toEqual({
      tests: kept,
      parts: [{ ...judged, tests: timed, reused: 1 }, judgedOf('b.test.ts', 'h')],
    })
  })

  it.each([
    ['test file text', { hash: 'changed' }],
    ['test result', { tests: [{ ...testOf('a.test.ts::t'), passed: false, failure: 'boom' }] }],
    ['stated steps', { tests: [{ ...testOf('a.test.ts::t'), statedSteps: 2, stepsReason: null, isSteady: false }] }],
    ['side taken', { hits: [{ siteKey: '["a.ts","d"]', side: 'true' as const, testKey: 'a.test.ts::t' }] }],
    ['side passes', { passes: [{ siteKey: '["a.ts","d"]', side: 'false' as const, passes: 4 }] }],
    ['verdict', { verdicts: [{ ...verdictOf('a.test.ts'), status: 'unreached' as const, catcher: null, deferred: 'b.test.ts' }] }],
    ['reads', { reads: [{ path: 'a.ts', hash: 'h' }] }],
    ['sources outside', { outside: [] }],
    ['sources changed during the run', { changed: [] }],
    ['verdict reads', { verdicts: [{ ...verdictOf('a.test.ts'), reads: { generation: 2, count: 1 } }], sequence: { generation: 2, units: ['b.ts#'] } }],
    ['verdict reuse', { verdicts: [{ ...verdictOf('a.test.ts'), isReused: true }] }],
  ])('rewrites a part whose %s changed', (_change, changed) => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'h'))

    // Act
    setJudged(record, { ...judgedOf('a.test.ts', 'h'), ...changed })

    // Assert
    expect(getJudged(record, { withHits: true })).toEqual([{ ...judgedOf('a.test.ts', 'h'), ...changed }])
  })

  it("keeps a part's test rows and hits when only its verdicts change, rewriting the verdicts alone", () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'h'))
    const kept = record.select({ id: testRuns.id }).from(testRuns).all()

    // Act
    setJudged(record, { ...judgedOf('a.test.ts', 'h'), verdicts: [{ ...verdictOf('a.test.ts'), reads: { generation: 2, count: 1 } }], sequence: { generation: 2, units: ['a.ts#'] } })

    // Assert
    const [part] = getJudged(record, { withHits: true })
    expect({ tests: record.select({ id: testRuns.id }).from(testRuns).all(), reads: part?.verdicts.map(({ reads }) => reads) }).toEqual({ tests: kept, reads: [{ generation: 2, count: 1 }] })
  })

  it('refuses a test key another test file already ran, since hits and verdicts name a test by its key alone', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'))
    expect(() => setJudged(record, { ...judgedOf('b.test.ts', 'b'), tests: [testOf('a.test.ts::t')], hits: [], verdicts: [], rerunFailing: [] })).toThrow()
  })

  it('drops the joint-check tests a rewritten part no longer runs, with the crushes they dropped', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'))
    expect(setVerified(record, { file: 'a.test.ts', candidates: 'c', dropped: [{ key: 'k', tests: ['a.test.ts::t'] }] })).toBeNull()

    // Act
    setJudged(record, judgedOf('a.test.ts', 'b'))

    // Assert
    expect([record.select().from(verifiedDropTests).all().length, getVerified(record)]).toEqual([0, [{ file: 'a.test.ts', candidates: 'c', dropped: [{ key: 'k', tests: [] }] }]])
  })

  it('reads back the tests that passed but failed their rerun, in run order', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    const judged = { ...judgedOf('a.test.ts', 'a'), tests: [testOf('a.test.ts::t'), testOf('a.test.ts::u'), testOf('a.test.ts::v')], rerunFailing: ['a.test.ts::v', 'a.test.ts::u'] }
    setJudged(record, judged)
    expect(getJudged(record, { withHits: false }).map(({ rerunFailing }) => rerunFailing)).toEqual([['a.test.ts::u', 'a.test.ts::v']])
  })

  it('leaves out the sides its tests took when the caller does not read them', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'))
    expect(getJudged(record, { withHits: false })).toEqual([{ ...judgedOf('a.test.ts', 'a'), hits: [] }])
  })

  it('leaves out a hit or verdict for a site no plan names, as one a plan written mid-run dropped', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    const judged = judgedOf('a.test.ts', 'a')
    setJudged(record, { ...judged, hits: [...judged.hits, { siteKey: 'gone', side: 'true', testKey: 'a.test.ts::t' }], verdicts: [...judged.verdicts, { ...verdictOf('a.test.ts'), key: 'gone' }] })
    expect(getJudged(record, { withHits: true })).toEqual([judged])
  })

  it('keeps each verdict with its catcher, backup and basis, by site', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const judged = judgedOf('a.test.ts', 'a')
    const second = testOf('a.test.ts::u')

    // Act
    setJudged(record, {
      ...judged,
      tests: [...judged.tests, second],
      verdicts: [
        { key: 's', status: 'caught', catcher: 'a.test.ts::t', backup: 'a.test.ts::u', reruns: 2, basis: 'b1', reads: { generation: 1, count: 0 }, isReused: false, deferred: null },
        { key: 'k', status: 'survived', catcher: null, backup: null, reruns: 2, basis: 'b2', reads: { generation: 1, count: 0 }, isReused: false, deferred: null },
      ],
    })

    // Assert
    expect(getJudgedNullable(record, 'a.test.ts')?.verdicts.map(({ key, status, catcher, backup, reruns, basis }) => [key, { status, catcher, backup, reruns, basis }])).toEqual([
      ['s', { status: 'caught', catcher: 'a.test.ts::t', backup: 'a.test.ts::u', reruns: 2, basis: 'b1' }],
      ['k', { status: 'survived', catcher: null, backup: null, reruns: 2, basis: 'b2' }],
    ])
  })

  it('keeps how many reruns each verdict cost in its part', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])

    // Act
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), verdicts: [{ ...verdictOf('a.test.ts'), reruns: 3 }] })

    // Assert
    const [part] = getJudged(record, { withHits: false })
    expect(part?.verdicts.map(({ reruns }) => reruns)).toEqual([3])
  })

  it('keeps the sources a test file run read with its part', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const reads = [{ path: 'a.ts', hash: 'h' }]

    // Act
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), reads })

    // Assert
    expect(getJudged(record, { withHits: false }).map(({ reads: each }) => each)).toEqual([reads])
  })

  it("stamps a part with its hash, failure, tests' outcomes and reads, and none for a file with no part", () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const judged = { ...judgedOf('a.test.ts', 'a'), failure: 'broke', reads: [{ path: 'a.ts', hash: 'h' }] }

    // Act
    setJudged(record, judged)

    // Assert
    const tests = judged.tests.map(({ key, passed }) => ({ key, passed }))
    expect([getPartStampNullable(record, 'a.test.ts'), getPartStampNullable(record, 'b.test.ts')]).toEqual([{ hash: judged.hash, failure: 'broke', tests, reads: judged.reads }, null])
  })

  // The writers are separate processes sharing one file, so an in-memory record, which only its own connection sees, would test no concurrency.
  it('keeps every part when test files in separate processes write theirs at once', { timeout: 60_000 }, async () => {
    // Arrange
    const path = join(folderOf(), 'record.db')
    using record = openRecord(path)
    setPlan(record, planned, [])
    const files = Array.from({ length: 6 }, (_, at) => `f${at}.test.ts`)
    const writerOf = (file: string): Promise<number | null> => {
      return new Promise((resolve) => {
        spawn(process.execPath, [join(import.meta.dirname, 'parts.writer.ts'), path, file], { stdio: 'inherit' }).on('exit', resolve)
      })
    }

    // Act
    const codes = await Promise.all(files.map(writerOf))

    // Assert
    const parts = getJudged(record, { withHits: true })
    expect({ codes, files: parts.map(({ file }) => file), tests: parts.map(({ tests }) => tests.length), hits: parts.map(({ hits }) => hits.length), reused: parts.map(({ reused }) => reused) }).toEqual({
      codes: files.map(() => 0),
      files,
      tests: files.map(() => 200),
      hits: files.map(() => 200),
      reused: files.map(() => 19),
    })
  })
})

describe('setFileFailure', () => {
  it('notes a failure a later phase found in a file whose part passed, keeping the first reason a part already holds', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'))
    setJudged(record, { ...judgedOf('b.test.ts', 'b'), failure: 'judge hook' })

    // Act
    setFileFailure(record, 'a.test.ts', 'verify hook')
    setFileFailure(record, 'b.test.ts', 'verify hook')

    // Assert
    expect(getJudged(record, { withHits: false }).map(({ file, failure }) => [file, failure])).toEqual([
      ['a.test.ts', 'verify hook'],
      ['b.test.ts', 'judge hook'],
    ])
  })
})

describe('getPartIsAllReusedNullable', () => {
  it('reads nothing for a test file with no part', () => {
    const record = recordOf()
    expect(getPartIsAllReusedNullable(record, 'a.test.ts')).toBeNull()
  })

  it('reads whether every verdict of a part was reused', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'))
    setJudged(record, { ...judgedOf('c.test.ts', 'c'), verdicts: [{ ...verdictOf('c.test.ts'), isReused: true }] })

    // Act
    const flags = ['a.test.ts', 'c.test.ts'].map((path) => getPartIsAllReusedNullable(record, path))

    // Assert
    expect(flags).toEqual([false, true])
  })
})

describe('clearGoneTestFiles', () => {
  it('deletes the parts of test files no longer on disk, their joint-check parts with them', () => {
    // Arrange
    const root = folderOf()
    writeFileSync(join(root, 'a.test.ts'), '')
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'))
    setJudged(record, judgedOf('gone.test.ts', 'g'))
    expect(setVerified(record, { file: 'gone.test.ts', candidates: 'c', dropped: [{ key: 'k', tests: ['gone.test.ts::t'] }] })).toBeNull()

    // Act
    clearGoneTestFiles(record, root)

    // Assert
    expect([getJudged(record, { withHits: true }).map(({ file }) => file), getVerified(record), record.select({ catcher: verdicts.catcher }).from(verdicts).all().length]).toEqual([['a.test.ts'], [], 1])
  })
})

describe('setVerified', () => {
  it('reads back each dropped crush with the tests that held it', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const judged = judgedOf('a.test.ts', 'a')
    setJudged(record, { ...judged, tests: [...judged.tests, testOf('a.test.ts::u')] })
    const verified = {
      file: 'a.test.ts',
      candidates: 'c',
      dropped: [
        { key: 'k', tests: ['a.test.ts::t', 'a.test.ts::u'] },
        { key: 'l', tests: [] },
      ],
    }

    // Act
    expect(setVerified(record, { ...verified, dropped: [] })).toBeNull()
    expect(setVerified(record, verified)).toBeNull()

    // Assert
    expect(getVerified(record)).toEqual([verified])
  })

  it('refuses a test file crush never judged as a missing part, since verify runs only after judging', () => {
    const record = recordOf()
    const error = setVerified(record, { file: 'a.test.ts', candidates: 'c', dropped: [] })
    expect(error?.message).toBe('a.test.ts has no judged part, so the joint check ran before judge saved it')
  })
})

describe('getCheckedCandidatesNullable', () => {
  it('reads the candidate set a test file checked last, or none before it checked one', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'))
    const before = getCheckedCandidatesNullable(record, 'a.test.ts')

    // Act
    expect(setVerified(record, { file: 'a.test.ts', candidates: 'c', dropped: [] })).toBeNull()

    // Assert
    expect([before, getCheckedCandidatesNullable(record, 'a.test.ts')]).toEqual([null, 'c'])
  })
})

describe('setCandidates', () => {
  it('reads back the candidates in order, each forced value as written', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    const list = [
      { key: 'k', point: 2, forced: 'once' as const, start: 0, edits: [{ start: 0, end: 9 }] },
      {
        key: 'l',
        point: 1,
        forced: true,
        start: 3,
        edits: [
          { start: 3, end: 4 },
          { start: 6, end: 7 },
        ],
      },
    ]
    setCandidates(record, list, 'basis')
    expect([getCandidates(record), getMergeBasis(record).data]).toEqual([list, 'basis'])
  })

  it('replaces the last candidates with their edits', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    setCandidates(
      record,
      [
        {
          key: 'k',
          point: 0,
          forced: true,
          start: 0,
          edits: [
            { start: 0, end: 1 },
            { start: 2, end: 3 },
          ],
        },
      ],
      'old',
    )
    setCandidates(record, [{ key: 'l', point: 0, forced: false, start: 0, edits: [{ start: 5, end: 6 }] }], 'new')
    expect(record.select({ startAt: candidateEdits.startAt }).from(candidateEdits).all()).toEqual([{ startAt: 5 }])
  })

  it('refuses one crush named twice', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    const candidate = { key: 'k', point: 2, forced: true, start: 0, edits: [{ start: 0, end: 9 }] }
    expect(() => setCandidates(record, [candidate, candidate], 'basis')).toThrow()
  })
})

describe('getMergeBasis', () => {
  it('refuses a record no merge has written as missing its merge basis, since the report rests its holds on that basis', () => {
    const { error } = getMergeBasis(recordOf())
    expect(error?.message).toBe('the record holds no merge basis, so judge has not merged its verdicts')
  })
})

describe('setHolds', () => {
  it('reads back the holds in key order, each with its tests', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    setHolds(record, [
      { key: 'l', basis: 'h', tests: ['t2', 't1'] },
      { key: 'k', basis: 'h', tests: [] },
    ])
    expect(getHolds(record)).toEqual([
      { key: 'k', basis: 'h', tests: [] },
      { key: 'l', basis: 'h', tests: ['t2', 't1'] },
    ])
  })

  it('replaces the last holds with their tests', () => {
    const record = recordOf()
    setPlan(record, planned, [])
    setHolds(record, [{ key: 'k', basis: 'h', tests: ['t1', 't2'] }])
    setHolds(record, [{ key: 'l', basis: 'h', tests: ['t3'] }])
    expect(record.select({ testKey: holdTests.testKey }).from(holdTests).all()).toEqual([{ testKey: 't3' }])
  })
})

describe('marked', () => {
  // A second connection holds the write lock on the same file, so an in-memory record, which no other connection can open, would never be locked.
  it('removes its marker once another connection lets go of the write lock it held past the busy timeout', async () => {
    // Arrange
    const path = join(folderOf(), 'record.db')
    using record = openRecord(path)
    record.$client.exec('pragma busy_timeout = 0')
    using holder = new DatabaseSync(path)
    const holdLock = async (): Promise<null> => {
      holder.exec('begin immediate')
      return null
    }
    // The holder lets go during the first wait between tries, so the second try removes the marker.
    const slept: number[] = []
    const clock: Clock = {
      now: () => 0,
      sleep: async (ms: number) => {
        slept.push(ms)
        holder.exec('commit')
      },
    }

    // Act
    const error = await marked(record, 'a.test.ts', holdLock, clock)

    // Assert
    expect({ error, markers: record.select().from(working).all(), slept }).toEqual({ error: null, markers: [], slept: [50] })
  })
})

describe('clearWorking', () => {
  it('clears a marker a killed run left standing', async () => {
    const record = recordOf()
    record.insert(working).values({ name: 'killed' }).run()
    clearWorking(record)
    expect(await settled(record)).toBeNull()
  })
})

describe('settled', () => {
  it('fails as still working once a test file has held its marker past the wait, naming it', async () => {
    // Arrange
    const record = recordOf()
    record.insert(working).values({ name: 'a.test.ts' }).run()
    let at = 0
    const clock: Clock = {
      now: () => at,
      sleep: async (ms: number) => {
        at += ms
      },
    }

    // Act
    const error = await settled(record, clock)

    // Assert
    expect({ isStillWorking: error instanceof StillWorking, message: error?.message, isPastWait: at > 120_000 }).toEqual({
      isStillWorking: true,
      message: 'test files still working after 120000 ms: a.test.ts; let the run holding them finish, or run `vp run record` if it stopped',
      isPastWait: true,
    })
  })

  it('fails at once on an error other than a file still working, never waiting it out', async () => {
    // Arrange
    using record = openRecord(memoryPath)
    record.$client.exec('drop table working')
    let at = 0
    const clock: Clock = {
      now: () => at,
      sleep: async (ms: number) => {
        at += ms
      },
    }

    // Act
    const error = await settled(record, clock)

    // Assert
    expect({ message: error?.message.includes('working'), at }).toEqual({ message: true, at: 0 })
  })

  it('ends once the last marker goes, even one whose work threw', async () => {
    // Arrange
    const record = recordOf()
    const error = await marked(record, 'a.test.ts', () => Promise.reject(new Error('boom')))

    // Act & Assert
    expect(await settled(record)).toBeNull()
    expect(error?.message).toBe('boom')
  })
})

describe('passEnded', () => {
  // A clock each sleep moves on by its step, so a wait of a day ends in a few looks.
  const clockOf = (step?: number): Clock & { at: () => number } => {
    let at = 0
    return {
      now: () => at,
      sleep: async (ms: number) => {
        at += step ?? ms
      },
      at: () => at,
    }
  }

  it('ends once every shard has ended the pass', async () => {
    // Arrange
    const record = recordOf()
    setPassEnded(record, { pass: 'judge', shard: 0, failure: null })
    setPassEnded(record, { pass: 'judge', shard: 1, failure: null })

    // Act
    const error = await passEnded(record, { pass: 'judge', shards: 2 })

    // Assert
    expect(error).toBeNull()
  })

  it('answers a shard that failed the pass at once, naming it, rather than waiting for the rest', async () => {
    // Arrange
    const record = recordOf()
    setPassEnded(record, { pass: 'parts', shard: 2, failure: 'boom' })
    const clock = clockOf()

    // Act
    const error = await passEnded(record, { pass: 'parts', shards: 3 }, clock)

    // Assert
    expect({ message: error?.message, at: clock.at() }).toEqual({ message: 'shard 2 failed its parts pass: boom', at: 0 })
  })

  it('keeps waiting while a shard is still in the pass, counting only that pass', async () => {
    // Arrange
    const record = recordOf()
    setPassEnded(record, { pass: 'judge', shard: 0, failure: null })
    setPassEnded(record, { pass: 'plan', shard: 1, failure: null })
    const clock = clockOf(60 * 60 * 1000)

    // Act
    const error = await passEnded(record, { pass: 'judge', shards: 2 }, clock)

    // Assert
    expect({ isRunning: error instanceof PassRunning, isPastDay: clock.at() > 24 * 60 * 60 * 1000 }).toEqual({ isRunning: true, isPastDay: true })
  })
})

describe('setReachChanges', () => {
  it('round trips a graph whose export name contains many double quotes', () => {
    const record = recordOf()
    const name = '"'.repeat(1020)
    const file = 'a.ts'
    const fileKey = encodeReachKey(['file', file])
    const exportKey = encodeReachKey(['export', file, name])
    const fields = { file, line: 1, parsed: true, ask: 'none' as const, alongside: '', onlyTests: '', sharedTests: '', unnamedTests: '', patternTests: '' }
    const savedNodes: ReachNode[] = [
      { ...fields, key: fileKey, kind: 'file', name: file },
      { ...fields, key: exportKey, kind: 'export', name },
    ]
    const addedEdges = [{ fromKey: fileKey, toKey: exportKey }]
    setReachChanges(record, { removedNodes: [], savedNodes, removedEdges: [], addedEdges })

    expect(getReachNodes(record)).toEqual(savedNodes)
    expect(getReachEdges(record)).toEqual(addedEdges)
  })

  it('removes a node with its edges, saves a changed node over its old row, and adds new edges', () => {
    // Arrange
    const record = recordOf()
    const nodeOf = (file: string, ask: 'none' | 'remove' = 'none'): ReachNode => ({
      key: encodeReachKey(['file', file]),
      file,
      kind: 'file',
      name: file,
      line: 1,
      parsed: true,
      ask,
      alongside: '',
      onlyTests: '',
      sharedTests: '',
      unnamedTests: '',
      patternTests: '',
    })
    const old = nodeOf('old.ts')
    const kept = nodeOf('kept.ts')
    const added = nodeOf('new.ts')
    setReachChanges(record, { removedNodes: [], savedNodes: [old, kept, added], removedEdges: [], addedEdges: [{ fromKey: old.key, toKey: kept.key }] })

    // Act
    const edge = { fromKey: added.key, toKey: kept.key }
    setReachChanges(record, { removedNodes: [old.key], savedNodes: [nodeOf(kept.file, 'remove')], removedEdges: [], addedEdges: [edge] })

    // Assert
    expect([getReachNodes(record).map(({ key, ask }) => [key, ask]), getReachEdges(record)]).toEqual([
      [
        [kept.key, 'remove'],
        [added.key, 'none'],
      ],
      [edge],
    ])
  })
})

describe('getHottestSides', () => {
  it('ranks the fork sides by the passes every test file made through them, then by site and side, cut to the count asked', () => {
    // Arrange
    const record = recordOf()
    setPlan(
      record,
      [
        {
          ...source,
          points: [
            { index: 0, decision: 'd', kind: 'if' },
            { index: 1, decision: 'e', kind: 'if' },
          ],
        },
      ],
      [],
    )
    setJudged(record, {
      ...judgedOf('a.test.ts', 'a'),
      passes: [
        { siteKey: '["a.ts","d"]', side: 'true', passes: 2 },
        { siteKey: '["a.ts","e"]', side: 'true', passes: 4 },
      ],
    })
    setJudged(record, {
      ...judgedOf('b.test.ts', 'b'),
      passes: [
        { siteKey: '["a.ts","d"]', side: 'true', passes: 3 },
        { siteKey: '["a.ts","d"]', side: 'false', passes: 4 },
      ],
    })

    // Act
    const hottest = getHottestSides(record, 2)

    // Assert
    expect(hottest).toEqual([
      { siteKey: '["a.ts","d"]', side: 'true', passes: 5 },
      { siteKey: '["a.ts","d"]', side: 'false', passes: 4 },
    ])
  })
})

describe('getSlowestTests', () => {
  it('ranks the slowest tests first, cut to the count asked', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const timed = (key: string, ns: number): Judged['tests'][number] => ({ ...testOf(key), ns })

    // Act
    setJudged(record, { ...judgedOf('a.test.ts', 'a'), tests: [timed('a.test.ts::fast', 1), timed('a.test.ts::slow', 9), timed('a.test.ts::mid', 5)], hits: [], verdicts: [] })

    // Assert
    expect(getSlowestTests(record, 2)).toEqual([
      { testKey: 'a.test.ts::slow', ns: 9 },
      { testKey: 'a.test.ts::mid', ns: 5 },
    ])
  })
})
