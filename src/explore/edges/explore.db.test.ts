import { describe, expect, it } from 'vite-plus/test'
import { snapshotOf } from '../../capture/capture.operations.ts'
import type { ExportCallInput } from '../../capture/capture.schema.ts'
import { setJudged } from '../../record/edges/parts.db.ts'
import { setPlan } from '../../record/edges/plan.db.ts'
import { memoryPath, openRecord, type Record } from '../../record/edges/record.db.ts'
import { clearExploreRuns, getCovered, getUnreplayable, getFindings, getSeeds, setExploreRun, setFindings } from './explore.db.ts'

// A record with one planned source and a part for `a.test.ts`, which its calls are written after.
const recordOf = (calls: ExportCallInput[] = []): Record => {
  const record = openRecord(memoryPath)
  const source = { path: 'a.ts', hash: 'h', points: [], switches: [], crushes: [], units: [], left: { excluded: 0, overlap: 0 } }
  setPlan(record, [source], [])
  const empty = { tests: [], hits: [], entered: [], verdicts: [], reads: [], rerunFailing: [], passes: [], outside: [], changed: [], assignees: [], properties: [] }
  const judged = { ...empty, file: 'a.test.ts', hash: 'a', reused: 0, sequence: { generation: 1, units: [] }, failure: null }
  setJudged(record, judged, { calls, clearVerification: false })
  return record
}

// One call of `a.ts#f` straight from the test that returned, with what a test changes laid over it.
const callOf = (call: Partial<ExportCallInput>): ExportCallInput => ({
  exportKey: 'a.ts#f',
  testKey: 'a.test.ts::t',
  parent: null,
  depth: 0,
  args: [],
  outcome: 'returned',
  result: null,
  thrownAt: null,
  steps: [],
  isPathCut: false,
  ...call,
})

describe('All Explore Store Tests', () => {
  describe('read', () => {
    it('keeps the seeds of each replayable export in the order the baselines kept them, with their tagged types', { meta: { steps: 112 } }, () => {
      // Arrange
      const when = new Date(5)

      // Act
      const record = recordOf([callOf({ args: [1] }), callOf({ args: [when, new Map([[1, 2]])].map(snapshotOf) })])

      // Assert
      expect(getSeeds(record)).toEqual(new Map([['a.ts#f', [[1], [when, new Map([[1, 2]])]]]]))
    })

    it('keeps replayable calls when another call of the same export is uncloned', { meta: { steps: 128 } }, () => {
      // Arrange

      // Act
      const record = recordOf([callOf({ args: [1] }), callOf({ args: [{ fn: (): number => 1 }].map(snapshotOf) }), callOf({ exportKey: 'a.ts#g', args: [2] })])

      // Assert
      expect(getSeeds(record)).toEqual(
        new Map([
          ['a.ts#f', [[1]]],
          ['a.ts#g', [[2]]],
        ]),
      )
    })

    it('names exports whose calls cannot be replayed', { meta: { steps: 132 } }, () => {
      // Arrange

      // Act
      const args = [{ fn: (): number => 1 }].map(snapshotOf)
      const record = recordOf([callOf({ args: [1] }), callOf({ args }), callOf({ exportKey: 'a.ts#g', args })])

      // Assert
      expect(getUnreplayable(record)).toEqual(['a.ts#g'])
    })

    it('counts each site a baseline call threw from as covered', { meta: { steps: 27 } }, () => {
      // Arrange

      // Act
      const record = recordOf([callOf({ args: [1], outcome: 'threw', thrownAt: 'a.ts:3' }), callOf({ args: [2] })])

      // Assert
      expect(getCovered(record)).toEqual(new Set(['a.ts:3']))
    })
  })

  describe('update', () => {
    it('adds the time of successive slices to the target timing', { meta: { steps: 0 } }, () => {
      using record = openRecord(memoryPath)
      setExploreRun(record, { key: 'a.test.ts#property', ms: 2000, at: 11, stopped: null })
      setExploreRun(record, { key: 'a.test.ts#property', ms: 2000, at: 12, stopped: null })

      expect(record.$client.prepare('select ms from explore_runs').all()).toEqual([{ ms: 4000 }])
    })

    it('starts a search with no scheduling history from the previous search', { meta: { steps: 0 } }, () => {
      using record = openRecord(memoryPath)
      setExploreRun(record, { key: 'a.ts#f', ms: 5, at: 10, stopped: null })
      clearExploreRuns(record)
      expect(record.$client.prepare('select target_key from explore_runs').all()).toEqual([])
    })

    it('keeps only the latest run of each target', { meta: { steps: 0 } }, () => {
      // Arrange
      const record = openRecord(memoryPath)
      setExploreRun(record, { key: 'a.ts#f', ms: 5, at: 10, stopped: null })

      // Act
      setExploreRun(record, { key: 'a.ts#f', ms: 7, at: 20, stopped: null })

      // Assert
      expect(record.$client.prepare('select target_key, explored_at from explore_runs').all()).toEqual([{ target_key: 'a.ts#f', explored_at: 20 }])
    })
  })

  describe('list', () => {
    it('replaces the findings of the targets an explore ran, leaving every other target as it was', { meta: { steps: 0 } }, () => {
      // Arrange
      const record = openRecord(memoryPath)
      const kept = { key: 'b.ts:2', kind: 'throw' as const, target: 'b.ts#g', file: 'b.ts', line: 2, function: 'g', input: '[1]', sourceHash: 'h1' }
      const gone = { key: 'a.ts:1', kind: 'throw' as const, target: 'a.ts#f', file: 'a.ts', line: 1, function: 'f', input: '[1]', sourceHash: 'h2' }
      setFindings(record, { plugin: 'explore', targets: [], findings: [kept, gone] })

      // Act
      setFindings(record, { plugin: 'explore', targets: ['a.ts#f'], findings: [] })

      // Assert
      expect(getFindings(record)).toEqual([{ ...kept, plugin: 'explore' }])
    })

    it('keeps the finding a second target left at a shared site when the first reruns and finds nothing', { meta: { steps: 0 } }, () => {
      // Arrange
      const record = openRecord(memoryPath)
      const first = { key: 'a.ts:1', kind: 'throw' as const, target: 'a.ts#f', file: 'a.ts', line: 1, function: 'f', input: '[1]', sourceHash: 'h' }
      const second = { ...first, target: 'a.ts#g', function: 'g' }
      setFindings(record, { plugin: 'explore', targets: ['a.ts#f', 'a.ts#g'], findings: [first, second] })

      // Act
      setFindings(record, { plugin: 'explore', targets: ['a.ts#f'], findings: [] })

      // Assert
      expect(getFindings(record)).toEqual([{ ...second, plugin: 'explore' }])
    })

    it("keeps another plugin's findings for a target when one plugin reruns it", { meta: { steps: 0 } }, () => {
      // Arrange
      const record = openRecord(memoryPath)
      const finding = { key: 'a.ts:1', kind: 'throw' as const, target: 'a.ts#f', file: 'a.ts', line: 1, function: 'f', input: '[1]', sourceHash: 'h' }
      setFindings(record, { plugin: 'explore', targets: [], findings: [finding] })
      setFindings(record, { plugin: 'crush-fuzz', targets: [], findings: [finding] })

      // Act
      setFindings(record, { plugin: 'crush-fuzz', targets: ['a.ts#f'], findings: [] })

      // Assert
      expect(getFindings(record)).toEqual([{ ...finding, plugin: 'explore' }])
    })
  })
})
