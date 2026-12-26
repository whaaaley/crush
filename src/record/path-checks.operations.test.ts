import { describe, expect, it } from 'vite-plus/test'
import { uncloned } from '../capture/capture.operations.ts'
import type { CallStep, ExportCallOutput } from '../capture/capture.schema.ts'
import { noSplitsOf, uncomparedOf } from './path-checks.operations.ts'

const side = (siteKey: string, taken: CallStep['side'], step = 1, passes = 1): CallStep => ({ siteKey, side: taken, step, passes })

const call = (steps: CallStep[], result: ExportCallOutput['result'], overrides: Partial<ExportCallOutput> = {}): ExportCallOutput => ({
  file: 'label.test.ts',
  position: 0,
  exportKey: 'label',
  testKey: 'label examples',
  parent: null,
  depth: 0,
  args: [],
  outcome: 'returned',
  result,
  thrownAt: null,
  steps,
  path: steps,
  isPathCut: false,
  ...overrides,
})

describe('No-split path checks', () => {
  const none: ReadonlySet<string> = new Set()
  const above = [side('threshold', 'true')]
  const below = [side('threshold', 'false')]
  const cases = [call(above, 1), call(above, 1), call(below, 1), call(below, 1)]

  it('finds a fork when all captured calls return the same value on both sides', { meta: { steps: 82 } }, () => {
    expect(noSplitsOf(cases, none)).toEqual([{ exportKey: 'label', siteKey: 'threshold', result: 1 }])
  })

  it('asks from one call on each side and rejects varying returns', { meta: { steps: 226 } }, () => {
    expect(noSplitsOf([call(above, 1), call(below, 1)], none)).toEqual(noSplitsOf(cases, none))
    expect(noSplitsOf([...cases, call(below, -1)], none)).toEqual([])
  })

  it('counts a call once on each side it took', { meta: { steps: 122 } }, () => {
    const loop = call([...above, side('threshold', 'false', 2)], 1)
    expect(noSplitsOf([loop], none)).toEqual(noSplitsOf(cases, none))
  })

  it('drops each cut or uncloned call while keeping the other calls', { meta: { steps: 169 } }, () => {
    expect(noSplitsOf([...cases, call(above, -1, { isPathCut: true }), call(below, -1, { args: [uncloned] })], none)).toEqual(noSplitsOf(cases, none))
  })

  it('does not ask of a loop test, which any iterating call takes both ways', { meta: { steps: 0 } }, () => {
    expect(noSplitsOf(cases, new Set(['threshold']))).toEqual([])
  })

  it('does not ask with only one side or an unknown return', { meta: { steps: 198 } }, () => {
    expect(noSplitsOf(cases.slice(2), none)).toEqual([])
    expect(noSplitsOf([...cases, call(above, uncloned)], none)).toEqual([])
    expect(noSplitsOf([...cases, call(below, 1, { outcome: 'threw' })], none)).toEqual([])
  })
})

describe('uncomparedOf', () => {
  it('counts each export call with an argument crush could not copy, leaving out cut calls', { meta: { steps: 0 } }, () => {
    // Arrange
    const steps = [side('fork', 'true')]

    // Act
    const counts = uncomparedOf([call(steps, 1, { args: [uncloned] }), call(steps, 1, { args: [uncloned], isPathCut: true }), call(steps, 1, { args: [1] })])

    // Assert
    expect([...counts]).toEqual([['label', 1]])
  })
})
