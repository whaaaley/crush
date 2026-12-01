import { describe, expect, it } from 'vite-plus/test'
import { baselineMsOf, judgeSpeedOf, judgeSpeedsOf } from './speed.ts'

describe('judgeSpeedsOf', () => {
  it('adds the shards counts and times each pass by the shard that took longest', { meta: { steps: 0 } }, () => {
    // Arrange
    const first = { ...judgeSpeedOf(), judge: { ms: 5, reruns: 2, sites: 1 }, merge: 3, verify: { ms: 1, reruns: 1 }, writes: 2, reused: 4 }
    const second = { ...judgeSpeedOf(), judge: { ms: 9, reruns: 3, sites: 2 }, verify: { ms: 4, reruns: 2 }, writes: 1, reused: 1 }

    // Act
    const total = judgeSpeedsOf([first, second])

    // Assert
    expect(total).toEqual({ judge: { ms: 9, reruns: 5, sites: 3 }, merge: 3, verify: { ms: 4, reruns: 3 }, writes: 3, reused: 5 })
  })
})

describe('baselineMsOf', () => {
  it('counts overlapping files once, as the wall time they ran together', { meta: { steps: 0 } }, () => {
    // Act
    const time = baselineMsOf([
      { started: 10, ended: 30, writes: 0 },
      { started: 0, ended: 20, writes: 0 },
    ])

    // Assert
    expect(time).toBe(30)
  })

  it('adds files that ran apart, leaving out the gap between them', { meta: { steps: 0 } }, () => {
    // Act
    const time = baselineMsOf([
      { started: 0, ended: 10, writes: 0 },
      { started: 20, ended: 25, writes: 0 },
    ])

    // Assert
    expect(time).toBe(15)
  })

  it('adds nothing for a file that ran wholly inside another', { meta: { steps: 0 } }, () => {
    // Act
    const time = baselineMsOf([
      { started: 0, ended: 40, writes: 0 },
      { started: 10, ended: 20, writes: 0 },
    ])

    // Assert
    expect(time).toBe(40)
  })
})
