import { describe, expect, it } from 'vite-plus/test'
import { snapshotOf, uncloned } from '../../capture/capture.operations.ts'
import type { ExportCallInput } from '../../capture/capture.schema.ts'
import type { Judged } from '../../judge/judge.schema.ts'
import { getExportCalls } from './calls.db.ts'
import { setJudged } from './parts.db.ts'
import { setPlan } from './plan.db.ts'
import { memoryPath, openRecord, type Record } from './record.db.ts'

const recordOf = (): Record => openRecord(memoryPath)

// One source with a fork point in `a.ts`, the site the calls below step at.
const source = { path: 'a.ts', hash: 'h', points: [{ index: 0, decision: 'd', kind: 'if' }], switches: [], crushes: [], units: [], left: { excluded: 0, overlap: 0 } }
const planned = [source]

// A part of one test, which a file's calls are written after.
const judgedOf = (file: string, hash: string): Judged => ({
  file,
  hash,
  tests: [{ key: `${file}::t`, passed: true, failure: null, steps: 1, ticks: 2, ns: 3, answers: [], keeps: null, statedSteps: null, stepsReason: null, isSteady: true }],
  hits: [],
  entered: [],
  verdicts: [],
  reads: [],
  reused: 0,
  rerunFailing: [],
  passes: [],
  outside: [],
  changed: [],
  assignees: [],
  sequence: { generation: 1, units: [] },
  failure: null,
})

// One call of `a.ts#f` with `n` its one argument, straight from the test, which took the planned point's true side twice at step `n + 1`.
const callOf = (n: number): ExportCallInput => ({
  exportKey: 'a.ts#f',
  testKey: 'a.test.ts::t',
  parent: null,
  depth: 0,
  args: [{ n }],
  outcome: 'returned',
  result: uncloned,
  thrownAt: null,
  steps: [{ step: n + 1, siteKey: '["a.ts","d"]', side: 'true', passes: 2 }],
  isPathCut: false,
})

describe('getExportCalls', () => {
  it('reads a path back cut when any call inside it was cut, though the call itself was not', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const parent = { ...callOf(0), steps: [1, 2, 3].map((step) => ({ step, siteKey: '["a.ts","d"]', side: 'true' as const, passes: 1 })) }
    const child = { ...callOf(1), parent: 0, depth: 1, steps: [], isPathCut: true }

    // Act
    setJudged(record, judgedOf('a.test.ts', 'a'), { calls: [parent, child], clearVerification: false })

    // Assert
    expect(getExportCalls(record).map(({ isPathCut }) => isPathCut)).toEqual([true, true])
  })
})

describe('setJudged with captured calls', () => {
  it('commits the test part and its captured calls together, rolling both back if a call cannot be stored', () => {
    using record = recordOf()
    setPlan(record, planned, [])
    const part = judgedOf('a.test.ts', 'a')

    setJudged(record, part, { calls: [callOf(0)], clearVerification: false })
    expect(getExportCalls(record).map(({ args }) => args)).toEqual([[{ n: 0 }]])

    const invalid = { ...callOf(1), parent: 10, depth: 1 }
    expect(() => setJudged(record, { ...part, hash: 'changed' }, { calls: [invalid], clearVerification: true })).toThrow('insert into "export_calls"')
    expect(getExportCalls(record).map(({ args }) => args)).toEqual([[{ n: 0 }]])
    expect(record.$client.prepare('select hash from test_files').get()?.hash).toBe('a')
  })

  it('reads back each call a file kept in the order given, its snapshots decoded and its steps by site', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const snapshotted = { ...callOf(1), args: [snapshotOf(undefined), snapshotOf(-0), uncloned] }

    // Act
    setJudged(record, judgedOf('a.test.ts', 'a'), { calls: [snapshotted, callOf(0)], clearVerification: false })

    // Assert
    expect(getExportCalls(record)).toEqual([
      { file: 'a.test.ts', position: 0, ...callOf(1), args: [undefined, -0, uncloned], path: callOf(1).steps },
      { file: 'a.test.ts', position: 1, ...callOf(0), path: callOf(0).steps },
    ])
  })

  it("gives a call's path its own steps merged with every call it made, in step order", () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    const outer = { ...callOf(0), steps: [1, 4].map((step) => ({ step, siteKey: '["a.ts","d"]', side: 'true' as const, passes: 1 })) }
    const inner = { ...callOf(1), parent: 0, depth: 1, steps: [{ step: 2, siteKey: '["a.ts","d"]', side: 'false' as const, passes: 1 }] }
    const innermost = { ...callOf(2), parent: 1, depth: 2, steps: [{ step: 3, siteKey: '["a.ts","d"]', side: 'true' as const, passes: 5 }] }

    // Act
    setJudged(record, judgedOf('a.test.ts', 'a'), { calls: [outer, inner, innermost], clearVerification: false })

    // Assert
    expect(getExportCalls(record).map(({ parent, path }) => [parent, path.map(({ step, side, passes }) => `${step}:${side}:${passes}`)])).toEqual([
      [null, ['1:true:1', '2:false:1', '3:true:5', '4:true:1']],
      [0, ['2:false:1', '3:true:5']],
      [1, ['3:true:5']],
    ])
  })

  it("replaces a file's calls whole, leaving another file's", () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'), { calls: [callOf(0), callOf(1)], clearVerification: false })
    setJudged(record, judgedOf('b.test.ts', 'a'), { calls: [{ ...callOf(0), testKey: 'b.test.ts::t' }], clearVerification: false })

    // Act
    setJudged(record, judgedOf('a.test.ts', 'a'), { calls: [callOf(2)], clearVerification: false })

    // Assert
    expect(getExportCalls(record).map(({ file, args, steps }) => [file, args[0], steps])).toEqual([
      ['a.test.ts', { n: 2 }, callOf(2).steps],
      ['b.test.ts', { n: 0 }, callOf(0).steps],
    ])
  })

  it('drops the steps of a site the plan no longer names, keeping the call', () => {
    // Arrange
    const record = recordOf()
    setPlan(record, planned, [])
    setJudged(record, judgedOf('a.test.ts', 'a'), { calls: [callOf(0)], clearVerification: false })

    // Act
    setPlan(record, [{ ...source, points: [] }], [])

    // Assert
    expect(getExportCalls(record).map(({ steps, path }) => [steps, path])).toEqual([[[], []]])
  })
})
