import { describe, expect, it } from 'vite-plus/test'
import { uncloned } from '../capture/capture.operations.ts'
import type { CallStep, ExportCallOutput } from '../capture/capture.schema.ts'
import { noSplitsOf, sameResultsOf, uncomparedOf } from './path-checks.operations.ts'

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

describe(
  'Same-result path checks',
  {
    meta: {
      justifies: [
        {
          id: 'behavior|src/record/path-checks.operations.ts|sameResultsOf|0|1',
          basis: '33488abcdecfcf0c4f85140443e0f47a80fff126c252e145bf7ade8d90167094',
          reason: 'no change: the sort reads only whether a comparison is negative, so a later key ordered by 1 or by undefined lands in the same place',
        },
      ],
    },
  },
  () => {
    const empty = [side('missing name', 'true')]
    const invalid = [side('missing name', 'false'), side('invalid age', 'true', 2)]
    const supported = [call(empty, ''), call(empty, ''), call(invalid, ''), call(invalid, '')]

    it('points at the first fork where ordered paths with the same stable result part', { meta: { steps: 92 } }, () => {
      expect(sameResultsOf(supported)).toEqual([{ exportKey: 'label', siteKey: 'missing name', result: '' }])
    })

    it('asks from one call on each path', { meta: { steps: 150 } }, () => {
      expect(sameResultsOf([call(empty, ''), call(invalid, '')])).toEqual(sameResultsOf(supported))
    })

    it('does not compare a path with varying results', { meta: { steps: 97 } }, () => {
      expect(sameResultsOf([...supported, call(empty, 'name')])).toEqual([])
    })

    it('keeps repeated forks and loop pass counts in path identity', { meta: { steps: 93 } }, () => {
      const loop = [side('loop', 'true'), side('loop', 'false', 2)]
      const longer = [side('loop', 'true', 1, 3), side('loop', 'false', 2)]
      expect(sameResultsOf([call(loop, ''), call(loop, ''), call(longer, ''), call(longer, '')])).toEqual([{ exportKey: 'label', siteKey: 'loop', result: '' }])
    })

    it('reports both parting forks when three paths share a return', { meta: { steps: 147 } }, () => {
      const third = [side('missing name', 'false'), side('invalid age', 'false', 2)]
      expect(
        sameResultsOf([...supported, call(third, ''), call(third, '')])
          .map(({ siteKey }) => siteKey)
          .sort(),
      ).toEqual(['invalid age', 'missing name'])
    })

    it('finds both parting forks of three paths given out of order', { meta: { steps: 96 } }, () => {
      const third = [side('missing name', 'false'), side('invalid age', 'false', 2)]
      const found = sameResultsOf([call(third, ''), call(empty, ''), call(invalid, '')]).map(({ siteKey }) => siteKey)
      expect(found.sort()).toEqual(['invalid age', 'missing name'])
    })

    it('pairs no paths whose steady results differ', { meta: { steps: 83 } }, () => {
      expect(sameResultsOf([call(empty, ''), call(empty, ''), call(invalid, 'age'), call(invalid, 'age')])).toEqual([])
    })

    it('pairs no paths whose every call threw, which return nothing to share', { meta: { steps: 21 } }, () => {
      expect(sameResultsOf([call(empty, '', { outcome: 'threw' }), call(invalid, '', { outcome: 'threw' })])).toEqual([])
    })

    it('points at the next fork when one path is a prefix of the other', { meta: { steps: 96 } }, () => {
      const prefix = invalid.slice(0, 1)
      expect(sameResultsOf([call(prefix, ''), call(prefix, ''), call(invalid, ''), call(invalid, '')])).toEqual([{ exportKey: 'label', siteKey: 'invalid age', result: '' }])
    })

    it('drops each cut or uncloned call while keeping the other calls', { meta: { steps: 189 } }, () => {
      expect(sameResultsOf([...supported, call(empty, 'name', { isPathCut: true }), call(invalid, 'name', { args: [uncloned] })])).toEqual(sameResultsOf(supported))
    })

    it('does not use calls from another export or from incomplete, unreplayable, or throwing calls', { meta: { steps: 179 } }, () => {
      const baseline = call(empty, '')
      const excluded = [call(invalid, '', { exportKey: 'other' }), call(invalid, '', { isPathCut: true }), call(invalid, '', { args: [uncloned] }), call(invalid, '', { outcome: 'threw' }), call(invalid, uncloned)]
      for (const each of excluded) expect(sameResultsOf([baseline, each])).toEqual([])
    })
  },
)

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
