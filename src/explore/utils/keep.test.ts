import { describe, expect, it } from 'vite-plus/test'
import { groupLimit, keptInputsOf } from './keep.ts'
import { recorded, scripted, seeded } from './draws.testing.ts'

describe('All Keep Tests', () => {
  describe('groups', () => {
    it('starts a group for each new path and joins an input to its path', { meta: { steps: 6 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)

      // Act
      kept.join({ a: 1 }, 5, false)
      kept.join({ a: 2 }, 5, false)
      kept.join({ a: 3 }, 6, false)

      // Assert
      expect(kept.groupList).toEqual([[{ a: 1 }, { a: 2 }], [{ a: 3 }]])
    })

    it('replaces a random member once a group is full, unless the input must join', { meta: { steps: 36 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      for (let a = 0; a < groupLimit; a++) kept.join({ a }, 5, false)

      // Act
      kept.join({ a: 'new' }, 5, false)
      const [full] = kept.groupList
      const afterReplace = full?.length
      kept.join({ a: 'seed' }, 5, true)

      // Assert
      expect([afterReplace, full?.some((each) => typeof each === 'object' && each !== null && 'a' in each && each.a === 'new'), full?.length]).toEqual([groupLimit, true, groupLimit + 1])
    })

    it('keeps a full group at its limit with no gaps however many inputs replace its members', { meta: { steps: 829 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      for (let a = 0; a < groupLimit; a++) kept.join({ a }, 5, false)

      // Act
      for (let a = 0; a < 200; a++) kept.join({ a: -a }, 5, false)

      // Assert
      const [full] = kept.groupList
      expect([full?.length, full?.every((each) => each !== undefined)]).toEqual([groupLimit, true])
    })
  })

  describe('keep rule', () => {
    it('keeps an input whose run took a side no earlier run did, queuing and handing it back as new', { meta: { steps: 38 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)

      // Act
      const firsts = [kept.keep({ a: 1 }, 1, new Map([['s', 1]])), kept.keep({ a: 2 }, 1, new Map([['s', 1]]))]

      // Assert
      expect([firsts, kept.queue]).toEqual([[true, false], [{ a: 1 }]])
    })

    it('counts a side taken many more times as new, by its hit count bucket', { meta: { steps: 82 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      kept.keep({ a: 1 }, 1, new Map([['s', 1]]))

      // Act
      const isNew = [kept.keep({ a: 2 }, 1, new Map([['s', 2]])), kept.keep({ a: 3 }, 1, new Map([['s', 3]])), kept.keep({ a: 4 }, 1, new Map([['s', 9]]))]

      // Assert
      expect(isNew).toEqual([true, false, true])
    })

    const bucketQuestion = 'tell|src/explore/utils/keep.ts|keptInputsOf.keep|2|1 << Math.min(topBucket, Math.ceil(Math.log2(count + 1)))'
    it('keeps each hit count bucket apart from the buckets below it, so a third bucket after the first two is new', { meta: { steps: 63, answers: bucketQuestion } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      kept.keep({ a: 1 }, 1, new Map([['s', 1]]))
      kept.keep({ a: 2 }, 1, new Map([['s', 2]]))

      // Act
      const isNew = kept.keep({ a: 4 }, 1, new Map([['s', 4]]))

      // Assert
      expect(isNew).toBe(true)
    })

    it('notes a new side after an old one in the same run', { meta: { steps: 43 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      kept.keep({ a: 1 }, 1, new Map([['s', 1]]))

      // Act
      const counts = new Map([
        ['s', 1],
        ['t', 1],
      ])
      const isNew = kept.keep({ a: 2 }, 1, counts)

      // Assert
      expect(isNew).toBe(true)
    })

    it('remembers every bucket a side was seen at, not only the last', { meta: { steps: 60 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      kept.keep({ a: 1 }, 1, new Map([['s', 1]]))
      kept.keep({ a: 2 }, 1, new Map([['s', 9]]))

      // Act
      const isNew = kept.keep({ a: 3 }, 1, new Map([['s', 1]]))

      // Assert
      expect(isNew).toBe(false)
    })

    it('joins nothing for an input with nothing new on a path a group already holds', { meta: { steps: 38 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      kept.keep({ a: 1 }, 1, new Map([['s', 1]]))

      // Act
      kept.keep({ a: 2 }, 1, new Map([['s', 1]]))

      // Assert
      expect(kept.groupList).toEqual([[{ a: 1 }]])
    })

    it('stops telling counts apart past the top bucket', { meta: { steps: 38 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      kept.keep({ a: 1 }, 1, new Map([['s', 300]]))

      // Act
      const isNew = kept.keep({ a: 2 }, 1, new Map([['s', 100_000]]))

      // Assert
      expect(isNew).toBe(false)
    })

    it('joins an input with nothing new to a path no group holds yet, without queuing it', { meta: { steps: 39 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)
      kept.keep({ a: 1 }, 1, new Map([['s', 1]]))

      // Act
      kept.keep({ a: 2 }, 2, new Map([['s', 1]]))

      // Assert
      expect([kept.groupList.length, kept.queue.length]).toEqual([2, 1])
    })

    it('gives a run a path, the same for the same sides in any order and another for other sides', { meta: { steps: 8 } }, () => {
      // Arrange
      const kept = keptInputsOf(seeded(1), () => {}, Number.POSITIVE_INFINITY)

      // Act
      const paths = [kept.pathOf(['a', 'b']), kept.pathOf(['b', 'a']), kept.pathOf(['a'])]

      // Assert
      expect([paths[0] === paths[1], paths[0] === paths[2]]).toEqual([true, false])
    })
  })

  describe('scripted draws', () => {
    it('gives each side the hash it draws, across the whole signed range', { meta: { steps: 15 } }, () => {
      // Arrange
      const kept = keptInputsOf(scripted([-0x80000000, 0x7fffffff]), () => {}, Number.POSITIVE_INFINITY)

      // Act
      const paths = [kept.pathOf(['a']), kept.pathOf(['b']), kept.pathOf(['a', 'b'])]

      // Assert
      expect(paths).toEqual([-0x80000000, 0x7fffffff, -0x80000000 ^ 0x7fffffff])
    })

    it('replaces the member of a full group the draw names', { meta: { steps: 37 } }, () => {
      // Arrange
      const kept = keptInputsOf(scripted([groupLimit - 1]), () => {}, Number.POSITIVE_INFINITY)
      for (let a = 0; a < groupLimit; a++) kept.join({ a }, 5, false)

      // Act
      kept.join({ a: 'new' }, 5, false)

      // Assert
      const [full] = kept.groupList
      expect([full?.[groupLimit - 1], full?.[0], full?.length]).toEqual([{ a: 'new' }, { a: 0 }, groupLimit])
    })
  })

  describe('draw ranges', () => {
    it('draws a side hash over the whole signed 32-bit range', { meta: { steps: 6 } }, () => {
      // Arrange
      const { random, asked } = recorded([0])

      // Act
      keptInputsOf(random, () => {}, Number.POSITIVE_INFINITY).pathOf(['a'])

      // Assert
      expect(asked).toEqual([[-0x80000000, 0x7fffffff]])
    })

    it('replaces a member of a full group over every member it holds', { meta: { steps: 37 } }, () => {
      // Arrange
      const { random, asked } = recorded([0])
      const kept = keptInputsOf(random, () => {}, Number.POSITIVE_INFINITY)
      for (let a = 0; a < groupLimit; a++) kept.join({ a }, 5, false)

      // Act
      kept.join({ a: 'new' }, 5, false)

      // Assert
      expect(asked).toEqual([[0, groupLimit - 1]])
    })
  })

  describe('new sides on known paths', () => {
    it('joins an input that took a new side to its path group even when the group exists', { meta: { steps: 49 } }, () => {
      // Arrange
      const kept = keptInputsOf(scripted([1, 2]), () => {}, Number.POSITIVE_INFINITY)
      kept.keep({ a: 1 }, 1, new Map([['s', 1]]))

      // Act
      kept.keep({ a: 2 }, 1, new Map([['t', 1]]))

      // Assert
      expect(kept.groupList).toEqual([[{ a: 1 }, { a: 2 }]])
    })

    it('keeps a group of kept inputs at its limit however many new sides join it', { meta: { steps: 265 } }, () => {
      // Arrange
      const kept = keptInputsOf(scripted([...Array.from({ length: groupLimit }, (_, at) => at), groupLimit, 0, groupLimit + 1, 0]), () => {}, Number.POSITIVE_INFINITY)

      // Act
      for (let at = 0; at < groupLimit + 2; at++) kept.keep({ a: at }, 1, new Map([[`s${at}`, 1]]))

      // Assert
      expect(kept.groupList[0]?.length).toBe(groupLimit)
    })
  })

  describe(
    'size limit',
    {
      meta: {
        justifies: [
          {
            id: 'tell|src/explore/utils/keep.ts|keptInputsOf.seenOf|0|0',
            basis: '1668e51ca11c89cbeac57167ccd956e35bd2d01c1eaeb8ac524f3f7c6567786f',
            reason: 'no change: a side is counted only once a run passed it, so every count is at least one and the bucket a starting bit of one would mark is never asked for',
          },
        ],
      },
    },
    () => {
      it('keeps an input as large as the limit, and none larger, though both took new sides', { meta: { steps: 42 } }, () => {
        // Arrange
        const kept = keptInputsOf(scripted([1, 2]), () => {}, 2)

        // Act
        const isNew = [kept.keep({ a: 1 }, 1, new Map([['s', 1]])), kept.keep({ a: 1, b: 2 }, 2, new Map([['t', 1]]))]

        // Assert
        expect([isNew, kept.queue]).toEqual([[true, false], [{ a: 1 }]])
      })
    },
  )

  describe('learning', () => {
    it('hands each newly kept input on to be learned, and no other', { meta: { steps: 42 } }, () => {
      // Arrange
      const learned: object[] = []
      const kept = keptInputsOf(
        scripted([1]),
        (base) => {
          learned.push(base)
        },
        Number.POSITIVE_INFINITY,
      )

      // Act
      kept.keep({ a: 1 }, 1, new Map([['s', 1]]))
      kept.keep({ a: 2 }, 1, new Map([['s', 1]]))

      // Assert
      expect(learned).toEqual([{ a: 1 }])
    })
  })
})
