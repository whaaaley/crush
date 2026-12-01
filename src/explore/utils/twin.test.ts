import { describe, expect, it } from 'vite-plus/test'
import { editsOf } from './edits.ts'
import { poolsOf } from './pools.ts'
import { recorded, scripted, seeded } from './draws.testing.ts'
import { readsOf } from './reads.ts'
import { type Twin, twinOf } from './twin.ts'
import { readAt } from './reads.testing.ts'

// The twin plan and variation over fresh pools that learned the given inputs.
const twinFor = (learned: object[] = [], seed = 1): Twin => {
  const r = seeded(seed)
  const pools = poolsOf(r)
  for (const each of learned) pools.learn(each, '')
  const { resized } = editsOf({ r, pools, readPathsOf: () => [], kept: () => [] })
  return twinOf({ r, pools, resized })
}

describe('All Twin Tests', () => {
  describe('plans', () => {
    it('frees every number and string the relation never read, nested ones included', { meta: { steps: 72 } }, () => {
      // Arrange
      const value = { level: 1, name: 'a', inner: { n: 2, s: 'b' } }
      const reads = readsOf(value, (proxied) => readAt(proxied, 'level'))

      // Act
      const plan = twinFor().planOf(value, reads, '', [])

      // Assert
      expect(plan).toEqual({ numbers: [], strings: ['name'], children: [['inner', { numbers: [['n', 2]], strings: ['s'], children: [], resizes: undefined, free: 2 }]], resizes: undefined, free: 3 })
    })

    it('frees a number the relation never read beside one it did', { meta: { steps: 30 } }, () => {
      // Arrange
      const value = { level: 1, n: 2 }
      const reads = readsOf(value, (proxied) => readAt(proxied, 'level'))

      // Act
      const plan = twinFor().planOf(value, reads, '', [])

      // Assert
      expect(plan?.numbers).toEqual([['n', 2]])
    })

    it('never frees a tag, which would change the shape of its object', { meta: { steps: 84 } }, () => {
      // Arrange
      const twin = twinFor([{ op: { kind: 'add', n: 1 } }, { op: { kind: 'neg' } }])

      // Act
      const plan = twin.planOf({ kind: 'add', n: 1 }, undefined, 'op', [])

      // Assert
      expect([plan?.strings, plan?.numbers]).toEqual([[], [['n', 1]]])
    })

    it('keeps the length of a tuple the seeds hold at one length under a named argument', { meta: { steps: 114 } }, () => {
      // Arrange
      const r = seeded(1)
      const pools = poolsOf(r)
      const seed = {
        left: [
          [1, 'a'],
          [2, 'b'],
        ],
      }
      pools.learnLengths(seed)
      const { resized } = editsOf({ r, pools, readPathsOf: () => [], kept: () => [] })

      // Act
      const plan = twinOf({ r, pools, resized }).planOf(seed.left, undefined, 'left', ['left'])

      // Assert
      expect([plan?.resizes, plan?.children.map(([, child]) => child.resizes)]).toEqual(['left', [undefined, undefined]])
    })

    it('frees the length of an array the relation never measured, under the key holding it', { meta: { steps: 52 } }, () => {
      // Arrange
      const value = { list: [true] }
      const reads = readsOf(value, (proxied) => readAt(readAt(proxied, 'list'), '0'))

      // Act
      const plan = twinFor().planOf(value, reads, '', [])

      // Assert
      expect(plan?.children).toEqual([['list', { numbers: [], strings: [], children: [], resizes: 'list', free: 1 }]])
    })

    it('plans nothing where the relation read every field and measured every array', { meta: { steps: 49 } }, () => {
      // Arrange
      const value = { level: 1, list: [] }
      const reads = readsOf(value, (proxied) => [readAt(proxied, 'level'), readAt(readAt(proxied, 'list'), 'length')])

      // Act
      const plan = twinFor().planOf(value, reads, '', [])

      // Assert
      expect(plan).toEqual(undefined)
    })

    it('names an array element by the key of the array holding it', { meta: { steps: 159 } }, () => {
      // Arrange
      const twin = twinFor([{ items: [{ kind: 'a', n: 1 }] }, { items: [{ kind: 'b' }] }])

      // Act
      const plan = twin.planOf({ items: [{ kind: 'a', n: 1 }] }, undefined, '', [])

      // Assert
      expect(plan?.children[0]?.[1].children[0]?.[1].strings).toEqual([])
    })
  })

  describe(
    'plan sizes',
    {
      meta: {
        justifies: [
          {
            id: 'crush|src/explore/utils/twin.ts|twinOf.vary|0|Array.isArray(varied)',
            basis: 'd0183ca614fcb770d4a8745b40b6ae1f78809ff4ff78dc9daa9ec5aacebdd661',
            reason: 'no change: a plan frees a length only for an array, and varying an array leaves an array, so the check never refuses',
          },
        ],
      },
    },
    () => {
      it('adds up the free fields of every nested object', { meta: { steps: 61 } }, () => {
        // Arrange
        const value = { a: { n: 1 }, b: { m: 2 } }

        // Act
        const plan = twinFor().planOf(value, undefined, '', [])

        // Assert
        expect(plan?.free).toBe(2)
      })

      it('never frees a string the relation read', { meta: { steps: 36 } }, () => {
        // Arrange
        const value = { name: 'a', other: 'b' }
        const reads = readsOf(value, (proxied) => readAt(proxied, 'name'))

        // Act
        const plan = twinFor().planOf(value, reads, '', [])

        // Assert
        expect(plan?.strings).toEqual(['other'])
      })
    },
  )

  describe('variations', () => {
    it('redraws every free number, string and object in one variation, keeping each change', { meta: { steps: 9980, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const twin = twinFor([{ n: 40, m: 41, s: 'z', t: 'y' }])
      const numbers: [string, number][] = [
        ['n', 1],
        ['m', 2],
      ]
      const plan = { numbers, strings: ['s', 't'], children: [], resizes: undefined, free: 4 }

      // Act
      const outcomes = new Set(Array.from({ length: 400 }, () => JSON.stringify(twin.vary({ n: 1, m: 2, s: 'a', t: 'b' }, plan))))

      // Assert
      expect(outcomes.has('{"n":40,"m":41,"s":"z","t":"y"}')).toBe(true)
    })

    it('varies two nested objects in one variation', { meta: { steps: 9513, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const twin = twinFor([{ a: { s: 'left' }, b: { s: 'right' } }])
      const child = { numbers: [], strings: ['s'], children: [], resizes: undefined, free: 1 }
      const children = [
        ['a', child],
        ['b', child],
      ] as [string, never][]
      const plan = { numbers: [], strings: [], children, resizes: undefined, free: 2 }

      // Act
      const outcomes = new Set(Array.from({ length: 200 }, () => JSON.stringify(twin.vary({ a: { s: 'a' }, b: { s: 'b' } }, plan))))

      // Assert
      expect(outcomes.has('{"a":{"s":"left"},"b":{"s":"right"}}')).toBe(true)
      expect([...outcomes].every((value) => !value.includes('"a":{"s":"right"}') && !value.includes('"b":{"s":"left"}'))).toBe(true)
    })

    it('never resizes an array whose plan frees no length', { meta: { steps: 700 } }, () => {
      // Arrange
      const twin = twinFor()
      const plan = { numbers: [], strings: [], children: [], resizes: undefined, free: 0 }

      // Act
      const lengths = new Set(Array.from({ length: 100 }, () => (twin.vary([1, 2], plan) as unknown[]).length))

      // Assert
      expect([...lengths]).toEqual([2])
    })

    it('redraws only the free fields, each by a coin, never changing the first side', { meta: { steps: 1264, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const twin = twinFor([{ level: 7, name: 'z' }])
      const value = { level: 1, name: 'a' }
      const plan = { numbers: [], strings: ['name'], children: [], resizes: undefined, free: 1 }

      // Act
      const outcomes = new Set(Array.from({ length: 100 }, () => JSON.stringify(twin.vary(value, plan))))

      // Assert
      expect([[...outcomes].toSorted(), value]).toEqual([['{"level":1,"name":"a"}', '{"level":1,"name":"z"}'], { level: 1, name: 'a' }])
    })

    it('redraws a free number from the numbers learned under its key', { meta: { steps: 2118, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const twin = twinFor([{ n: 40 }])
      const plan = { numbers: [['n', 1]] as [string, number][], strings: [], children: [], resizes: undefined, free: 1 }

      // Act
      const outcomes = new Set(Array.from({ length: 200 }, () => Number(readAt(Object(twin.vary({ n: 1 }, plan)), 'n'))))

      // Assert
      expect([outcomes.has(1), outcomes.has(40)]).toEqual([true, true])
    })

    it('redraws inside a nested free object, keeping an untouched one the same object', { meta: { steps: 2777, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const twin = twinFor([{ inner: { s: 'z' } }])
      const inner = { s: 'a' }
      const plan = { numbers: [], strings: [], children: [['inner', { numbers: [], strings: ['s'], children: [], resizes: undefined, free: 1 }]] as [string, never][], resizes: undefined, free: 1 }

      // Act
      const outcomes = Array.from({ length: 100 }, () => readAt(Object(twin.vary({ inner }, plan)), 'inner'))

      // Assert
      expect([outcomes.some((each) => each === inner), outcomes.some((each) => JSON.stringify(each) === '{"s":"z"}')]).toEqual([true, true])
    })

    it('now and then resizes an array whose length is free', { meta: { steps: 2100, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const twin = twinFor()
      const plan = { numbers: [], strings: [], children: [], resizes: 'list', free: 1 }

      // Act
      const lengths = new Set(Array.from({ length: 200 }, () => (twin.vary([1, 2], plan) as unknown[]).length))

      // Assert
      expect([lengths.has(2), lengths.has(1) || lengths.has(3)]).toEqual([true, true])
    })
  })

  describe('scripted draws', () => {
    // The variation over pools that learned `z` under `s`, drawing the given values in turn.
    const scriptedTwin = (draws: number[]): Twin => {
      const r = scripted(draws)
      const pools = poolsOf(r)
      pools.learn({ s: 'z' }, '')
      const { resized } = editsOf({ r, pools, readPathsOf: () => [], kept: () => [] })
      return twinOf({ r, pools, resized })
    }
    const strings = { numbers: [], strings: ['s'], children: [], resizes: undefined, free: 1 }

    it('redraws a free field on a draw below half of a thousand, and keeps it at half or above', { meta: { steps: 60 } }, () => {
      expect([scriptedTwin([499, 0]).vary({ s: 'a' }, strings), scriptedTwin([500]).vary({ s: 'a' }, strings)]).toEqual([{ s: 'z' }, { s: 'a' }])
    })

    it('redraws a free number on a draw below half of a thousand', { meta: { steps: 36 } }, () => {
      // Arrange
      const twin = scriptedTwin([0, 5, -3])
      const plan = { numbers: [['n', 1]] as [string, number][], strings: [], children: [], resizes: undefined, free: 1 }

      // Act & Assert
      expect(twin.vary({ n: 1 }, plan)).toEqual({ n: -3 })
    })

    it('resizes a free array on a draw below a quarter of a hundred, and keeps it from a quarter up', { meta: { steps: 60 } }, () => {
      // Arrange
      const plan = { numbers: [], strings: [], children: [], resizes: 'list', free: 1 }

      // Act
      const sizes = [scriptedTwin([24, 1, 0]).vary([1, 2], plan), scriptedTwin([25]).vary([1, 2], plan)]

      // Assert
      expect(sizes).toEqual([[2], [1, 2]])
    })

    it('keeps a free number on a draw of half a thousand', { meta: { steps: 23 } }, () => {
      // Arrange
      const twin = scriptedTwin([500])
      const plan = { numbers: [['n', 1]] as [string, number][], strings: [], children: [], resizes: undefined, free: 1 }

      // Act & Assert
      expect(twin.vary({ n: 1 }, plan)).toEqual({ n: 1 })
    })
  })

  describe('draw ranges', () => {
    it('draws each free field coin from zero to 999 and the array coin from zero to 99', { meta: { steps: 23 } }, () => {
      // Arrange
      const { random, asked } = recorded([999, 999, 99])
      const pools = poolsOf(random)
      const { resized } = editsOf({ r: random, pools, readPathsOf: () => [], kept: () => [] })
      const twin = twinOf({ r: random, pools, resized })
      const plan = { numbers: [['n', 1]] as [string, number][], strings: ['s'], children: [], resizes: 'list', free: 3 }

      // Act
      twin.vary(Object.assign([1], { n: 1, s: 'a' }), plan)

      // Assert
      expect(asked).toEqual([
        [0, 999],
        [0, 999],
        [0, 99],
      ])
    })
  })
})
