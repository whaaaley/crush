import { describe, expect, it } from 'vite-plus/test'
import { judgeSpeedOf, judgeSpeedsOf } from './speed.ts'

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
