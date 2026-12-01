import { describe, expect, it } from 'vite-plus/test'
import { safe } from '../utils/safe.ts'
import { itemAt } from '../utils/lookup.ts'
import { lowest, seeded } from './utils/draws.testing.ts'
import { searchOf, shareOf, type Found, type Target, type Verdict } from './explore.operations.ts'
import { readAt } from './utils/reads.testing.ts'

type Order = { tier: string; total: number }
const search = (input: Parameters<typeof searchOf>[0] & Parameters<ReturnType<typeof searchOf>>[0]): Found => searchOf(input)(input)

// A clock that moves one millisecond each read, so a search's limit is a count of reads, one each call of the target, rather than of machine time.
const tickingClock = (from = 1000): (() => number) => {
  let at = from
  return () => at++
}

// A clock that stands still for its first reads and then jumps past any small limit, so a search with a limit of 1 calls its target once fewer than the reads.
const stoppedAfter = (reads: number): (() => number) => {
  let read = 0
  return () => (read++ < reads ? 0 : 10)
}

describe('All Explore Tests', () => {
  describe('search', () => {
    it('finds nothing for a target with no seed, trying no input', { meta: { steps: 1 } }, () => {
      // Arrange
      let tried = 0
      const property = (): Verdict => {
        tried++
        return 'failed'
      }
      const target: Target = { seeds: [], property, counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 10, now: tickingClock() })

      // Assert
      expect([found, tried]).toEqual([undefined, 0])
    })

    it('finds an input joining a string one seed holds with a number another holds', { meta: { steps: 787 } }, () => {
      // Arrange
      const counts = new Map<string, number>()
      const property = (input: object): Verdict => {
        const { tier, total } = input as Order
        counts.set(tier === 'gold' ? 'gold' : 'other', 1)
        return tier === 'gold' && total === 100 ? 'failed' : 'passed'
      }
      const seeds = [
        { tier: 'gold', total: 3 },
        { tier: 'basic', total: 100 },
      ]
      const target: Target = { seeds, property, counts }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 100_000, now: tickingClock() })

      // Assert
      expect(found?.input).toEqual({ tier: 'gold', total: 100 })
    })

    it('keeps a failing input as it was before the target ran, though the target changed it', { meta: { steps: 89 } }, () => {
      // Arrange
      const property = (input: object): Verdict => {
        Reflect.set(input, 'handled', true)
        return 'failed'
      }
      const target: Target = { seeds: [{ n: 6, handled: false }], property, counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 10, now: tickingClock() })

      // Assert
      expect(found?.input).toEqual({ n: 6, handled: false })
    })

    it('keeps target writes out of the corpus, including circular links', { meta: { steps: 100 } }, () => {
      const seed = { child: {} }
      const property = (input: object): Verdict => {
        Reflect.set(Object(readAt(input, 'child')), 'parent', input)
        return 'stopped'
      }
      search({ target: { seeds: [seed], property, counts: new Map() }, random: seeded(1), limitMs: 10, now: tickingClock() })
      expect(seed).toEqual({ child: {} })
    })

    it('finds nothing in a property no input fails', { meta: { steps: 349 } }, () => {
      // Arrange
      const target: Target = { seeds: [{ tier: 'gold', total: 3 }], property: () => 'passed', counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 4, now: tickingClock() })

      // Assert
      expect(found).toEqual(undefined)
    })

    it('never reports a discarded input as a finding', { meta: { steps: 379 } }, () => {
      // Arrange
      const property = (input: object): Verdict => ((input as Order).total === 100 ? 'discarded' : 'passed')
      const seeds = [
        { tier: 'gold', total: 100 },
        { tier: 'gold', total: 1 },
      ]
      const target: Target = { seeds, property, counts: new Map() }

      // Act
      const found = search({ target, random: seeded(2), limitMs: 4, now: tickingClock() })

      // Assert
      expect(found).toEqual(undefined)
    })

    it('varies a twin input only in the fields its relation never read', { meta: { steps: 1402 } }, () => {
      // Arrange
      type Pair = { left: Order; right: Order | null }
      const seen: Order[] = []
      const related = (input: object): boolean => {
        const { left, right } = input as Pair
        return left.tier === right?.tier
      }
      const property = (input: object): Verdict => {
        const pair = input as Pair
        if (!pair.right || !related(pair)) return 'discarded'
        seen.push(pair.right)
        return pair.left.total === pair.right.total ? 'passed' : 'failed'
      }
      const twin = { first: 'left', second: 'right', related }
      const seeds = [
        { left: { tier: 'gold', total: 1 }, right: { tier: 'gold', total: 1 } },
        { left: { tier: 'gold', total: 5 }, right: { tier: 'gold', total: 5 } },
      ]
      const target: Target = { seeds, property, counts: new Map(), twin }

      // Act
      const found = search({ target, random: seeded(3), limitMs: 100_000, now: tickingClock() })

      // Assert
      const pair = found?.input as Pair | undefined
      expect(pair && pair.left.tier === pair.right?.tier && pair.left.total !== pair.right?.total).toEqual(true)
    })

    it('never draws a value that is no number for a number field', { meta: { steps: 551 } }, () => {
      // Arrange
      const property = (input: object): Verdict => (typeof readAt(input, 'n') === 'number' ? 'passed' : 'failed')
      const target: Target = { seeds: [{ n: 1 }, { n: 2 }], property, counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 8, now: tickingClock() })

      // Assert
      expect(found).toEqual(undefined)
    })

    it('stops at its limit however far the clock started from zero', { meta: { steps: 354 } }, () => {
      // Arrange
      let tried = 0
      const property = (): Verdict => {
        tried++
        return 'passed'
      }
      const target: Target = { seeds: [{ n: 1 }], property, counts: new Map() }

      // Act
      search({ target, random: seeded(1), limitMs: 4, now: tickingClock(5000) })

      // Assert
      expect(tried < 50).toBe(true)
    })

    it('varies a second side through a twin whose relation reads only the first side', { meta: { steps: 1180 } }, () => {
      // Arrange
      type Pair = { left: { level: number; secret: number }; right: { level: number; secret: number } | null }
      const related = (input: object): boolean => {
        const { left, right } = input as Pair
        return left.level === right?.level
      }
      const property = (input: object): Verdict => {
        const pair = input as Pair
        if (!pair.right || !related(pair)) return 'discarded'
        return pair.left.secret === pair.right.secret ? 'passed' : 'failed'
      }
      const seeds = [
        { left: { level: 1, secret: 1 }, right: { level: 1, secret: 1 } },
        { left: { level: 2, secret: 5 }, right: { level: 2, secret: 5 } },
      ]
      const target: Target = { seeds, property, counts: new Map(), twin: { first: 'left', second: 'right', related } }

      // Act
      const found = search({ target, random: seeded(2), limitMs: 100_000, now: tickingClock() })

      // Assert
      const pair = found?.input as Pair | undefined
      expect([pair?.left.level === pair?.right?.level, pair?.left.secret !== pair?.right?.secret]).toEqual([true, true])
    })

    it('draws the same inputs from the same seed, and other inputs from another', { meta: { steps: 35479, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const runOf = (seed: number): Order[] => {
        const tried: Order[] = []
        const property = (input: object): Verdict => {
          tried.push(input as Order)
          return 'passed'
        }
        const seeds = [
          { tier: 'gold', total: 3 },
          { tier: 'basic', total: 9 },
        ]
        const target: Target = { seeds, property, counts: new Map() }
        search({ target, random: seeded(seed), limitMs: 100, now: tickingClock() })
        return tried
      }

      // Act
      const first = runOf(5)

      // Assert
      expect(runOf(5)).toEqual(first)
      expect(runOf(15)).not.toEqual(first)
    })
  })

  describe('loop', () => {
    // How many edit kinds a run drew, one for each edit it made.
    const editsOf = (asked: [number, number][]): number => asked.filter(([min, max]) => min === 1 && max === 12).length

    it('calls the target not even on its seeds with no budget', { meta: { steps: 89 } }, () => {
      // Arrange
      let calls = 0
      const property = (): Verdict => {
        calls++
        return 'passed'
      }
      const target: Target = { seeds: [{ a: 1 }, { a: 2 }], property, counts: new Map() }

      // Act
      search({ target, random: seeded(1), limitMs: 0, now: tickingClock() })

      // Assert
      expect(calls).toBe(0)
    })

    it('calls the target not at all once exactly the limit has passed', { meta: { steps: 56 } }, () => {
      // Arrange
      let calls = 0
      const property = (): Verdict => {
        calls++
        return 'passed'
      }
      const target: Target = { seeds: [{ a: 1 }], property, counts: new Map() }

      // Act
      search({ target, random: seeded(1), limitMs: 1, now: tickingClock() })

      // Assert
      expect(calls).toBe(0)
    })

    it('keeps a failure a seed shows, though the budget allows no call past it', { meta: { steps: 66 } }, () => {
      // Arrange
      const target: Target = { seeds: [{ a: 1 }], property: () => 'failed', counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 2, now: tickingClock() })

      // Assert
      expect(found).toEqual({ input: { a: 1 } })
    })

    it('keeps a failure an edit shows in its discard check, though the budget ends before its test', { meta: { steps: 294 } }, () => {
      // Arrange
      const property = (input: object): Verdict => (readAt(input, 'a') === 1 ? 'passed' : 'failed')
      const target: Target = { seeds: [{ a: 1 }], property, counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 8, now: tickingClock() })

      // Assert
      expect(found).toEqual({ input: { a: -4 } })
    })

    it('calls the target no more once a run fails', { meta: { steps: 588 } }, () => {
      // Arrange
      let calls = 0
      const property = (input: object): Verdict => {
        calls++
        return readAt(input, 'a') === 1 ? 'passed' : 'failed'
      }
      const target: Target = { seeds: [{ a: 1 }], property, counts: new Map() }
      const callsWithin = (limitMs: number): number => {
        calls = 0
        search({ target, random: seeded(1), limitMs, now: tickingClock() })
        return calls
      }

      // Act
      const counted = [callsWithin(8), callsWithin(100)]

      // Assert
      expect(counted[0]).toBe(counted[1])
    })

    it('returns a failing seed before running the next one', { meta: { steps: 102 } }, () => {
      // Arrange
      const tried: number[] = []
      const property = (input: object): Verdict => {
        tried.push(Number(readAt(input, 'a')))
        return 'failed'
      }
      const target: Target = { seeds: [{ a: 1 }, { a: 2 }], property, counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 100, now: tickingClock() })

      // Assert
      expect([found, tried]).toEqual([{ input: { a: 1 } }, [1]])
    })

    it('keeps no failure a run on the read-tracking proxy shows that the plain input never does', { meta: { steps: 19791, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const property = (input: object): Verdict => {
        structuredClone(input)
        return 'passed'
      }
      const target: Target = { seeds: [{ a: 1 }, { a: 2 }], property: (input) => (safe(() => property(input)).error ? 'failed' : 'passed'), counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 200, now: tickingClock() })

      // Assert
      expect(found).toBe(undefined)
    })

    it('calls a twin relation no more once an edited input has failed', { meta: { steps: 2336 } }, () => {
      // Arrange
      const events: string[] = []
      type Pair = { left: { n: number }; right: { n: number } | null }
      const property = (input: object): Verdict => {
        const { left } = input as Pair
        const verdict = left.n === 1 ? 'passed' : 'failed'
        events.push(verdict)
        return verdict
      }
      const related = (): boolean => {
        events.push('related')
        return true
      }
      const target: Target = { seeds: [{ left: { n: 1 }, right: { n: 1 } }], property, counts: new Map(), twin: { first: 'left', second: 'right', related } }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 100_000, now: tickingClock() })

      // Assert
      expect([found !== undefined, events.slice(events.indexOf('failed') + 1)]).toEqual([true, []])
    })

    it('calls a twin relation no more once the budget is spent', { meta: { steps: 285 } }, () => {
      // Arrange
      const calls: string[] = []
      const property = (): Verdict => {
        calls.push('property')
        return 'passed'
      }
      const related = (): boolean => {
        calls.push('related')
        return true
      }
      const target: Target = { seeds: [{ left: { a: 1 }, right: { a: 1 } }], property, counts: new Map(), twin: { first: 'left', second: 'right', related } }

      // Act
      search({ target, random: seeded(1), limitMs: 2, now: tickingClock() })

      // Assert
      expect(calls).toEqual(['property'])
    })

    it('calls the target no more once it answers stopped', { meta: { steps: 102 } }, () => {
      // Arrange
      let calls = 0
      const property = (): Verdict => {
        calls++
        return 'stopped'
      }
      const target: Target = { seeds: [{ a: 1 }, { a: 2 }], property, counts: new Map() }

      // Act
      const found = search({ target, random: seeded(1), limitMs: 100_000, now: tickingClock() })

      // Assert
      expect([found, calls]).toEqual([undefined, 1])
    })

    it('runs no input past the seeds with no budget', { meta: { steps: 56 } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const target: Target = { seeds: [{ a: 1 }], property: () => 'passed', counts: new Map() }

      // Act
      search({ target, random, limitMs: 0, now: tickingClock() })

      // Assert
      expect(editsOf(asked)).toBe(0)
    })

    it('runs each edited input once, using that call for its discard check and path', { meta: { steps: 24771, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const { random, asked } = lowest()
      let calls = 0
      const property = (): Verdict => {
        calls++
        return 'passed'
      }
      const target: Target = { seeds: [{ a: 1 }], property, counts: new Map() }

      // Act
      search({ target, random, limitMs: 1, now: stoppedAfter(256) })

      // Assert
      expect({ calls, edits: editsOf(asked) }).toEqual({ calls: 255, edits: 255 })
    })

    it('never redraws a tag on the top level of an input alone, drawing nothing for it', { meta: { steps: 25788, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const target: Target = { seeds: [{ kind: 'add', n: 1 }, { kind: 'neg' }], property: () => 'passed', counts: new Map() }

      // Act
      search({ target, random, limitMs: 1, now: stoppedAfter(256) })

      // Assert
      const [first, second] = asked.flatMap(([min, max], at) => (min === 1 && max === 12 ? [at] : []))
      expect(asked.slice((first ?? 0) + 1, second)).toEqual([
        [0, 1],
        [0, 1],
        [0, 0],
        [0, 1],
      ])
    })

    it('keeps every seed in its path group, past the limit a group holds for kept inputs', { meta: { steps: 24420, stepsReason: 'only a call run past the rerun limit shows the stop' } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const seeds = Array.from({ length: 10 }, (_, a) => ({ a }))
      const target: Target = { seeds, property: () => 'passed', counts: new Map() }

      // Act
      search({ target, random, limitMs: 1, now: stoppedAfter(256) })

      // Assert
      const firstEdit = asked.findIndex(([min, max]) => min === 1 && max === 12)
      expect(asked[firstEdit - 1]).toEqual([0, 9])
    })

    it('tries one twin input per edit when its relation read every field, leaving nothing free', { meta: { steps: 30496, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const related = (input: object): boolean => readAt(readAt(input, 'left'), 'a') === readAt(readAt(input, 'right'), 'a')
      const twin = { first: 'left', second: 'right', related }
      const target: Target = { seeds: [{ left: { a: 1 }, right: { a: 1 } }], property: () => 'passed', counts: new Map(), twin }

      // Act
      search({ target, random, limitMs: 1, now: stoppedAfter(256) })

      // Assert
      // Each edit uses one mirrored call and one relation call.
      expect(editsOf(asked)).toBe(Math.ceil(254 / 2) + 1)
    })

    it('never frees a tag on the first side of a twin input, so its second side keeps the shape', { meta: { steps: 23731, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const twin = { first: 'left', second: 'right', related: (): boolean => true }
      const seeds = [
        { left: { kind: 'add', n: 1 }, right: null },
        { left: { kind: 'neg' }, right: null },
      ]
      const target: Target = { seeds, property: () => 'passed', counts: new Map(), twin }

      // Act
      search({ target, random, limitMs: 1, now: stoppedAfter(256) })

      // Assert
      // Two seed calls, then one mirrored call, one relation call, and two variations per edit.
      expect(editsOf(asked)).toBe(Math.floor(253 / 4) + 1)
    })

    it('stops at the first check where exactly the limit has passed', { meta: { steps: 133 } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const target: Target = { seeds: [{ a: 1 }], property: () => 'passed', counts: new Map() }

      // Act
      search({ target, random, limitMs: 2, now: tickingClock() })

      // Assert
      expect(editsOf(asked)).toBe(1)
    })

    it('groups the seeds by the sides their runs took, drawing a parent group over every group', { meta: { steps: 25502, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const counts = new Map<string, number>()
      // The second seed takes one side more than the first, so the two runs differ under any hashes the draws give.
      const property = (input: object): Verdict => {
        counts.set('x', 1)
        if (readAt(input, 'a') === 2) counts.set('y', 1)
        return 'passed'
      }
      const target: Target = { seeds: [{ a: 1 }, { a: 2 }], property, counts }

      // Act
      search({ target, random, limitMs: 1, now: stoppedAfter(256) })

      // Assert
      const firstEdit = asked.findIndex(([min, max]) => min === 1 && max === 12)
      const beforeFirstEdit = asked.slice(0, firstEdit)
      expect(beforeFirstEdit.slice(-2)).toEqual([
        [0, 1],
        [0, 0],
      ])
    })

    it('draws seventeen edits for an input the property keeps discarding, the first and sixteen redraws', { meta: { steps: 2537 } }, () => {
      // Arrange
      const property = (input: object): Verdict => (readAt(input, 'seen') ? 'passed' : 'discarded')
      const target: Target = { seeds: [{ a: 1 }], property, counts: new Map() }

      const editsWithin = (reads: number): number => {
        const draws = lowest()
        search({ target, random: draws.random, limitMs: 1, now: stoppedAfter(reads) })
        return editsOf(draws.asked)
      }

      // Act
      const drawn = [editsWithin(18), editsWithin(19)]

      // Assert
      expect(drawn).toEqual([17, 18])
    })

    it('tries at most twelve second sides of one edited twin input', { meta: { steps: 81233, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const first = Object.fromEntries(Array.from({ length: 20 }, (_, at) => [`f${at}`, at]))
      const twin = { first: 'left', second: 'right', related: (): boolean => true }
      const target: Target = { seeds: [{ left: first, right: first }], property: () => 'passed', counts: new Map(), twin }

      // Act
      search({ target, random, limitMs: 1, now: stoppedAfter(256) })

      // Assert
      expect(editsOf(asked)).toBe(Math.floor(254 / 14) + 1)
    })

    it('tries one second side more than the free fields of an edited twin input below twelve', { meta: { steps: 24704, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const { random, asked } = lowest()
      const twin = { first: 'left', second: 'right', related: (): boolean => true }
      const target: Target = { seeds: [{ left: { a: 1, b: 2 }, right: { a: 1, b: 2 } }], property: () => 'passed', counts: new Map(), twin }

      // Act
      search({ target, random, limitMs: 1, now: stoppedAfter(256) })

      // Assert
      expect(editsOf(asked)).toBe(Math.floor(254 / 5) + 1)
    })
  })

  describe(
    'first edits',
    {
      meta: {
        justifies: [
          {
            id: 'tell|src/explore/explore.operations.ts|search.baseOf|0|null',
            basis: 'a6036d1a4a55d11ea49a31325a1761cf300fbb18b06f58adc97defc646b9c122',
            reason: 'no change: the second side of a base is never read, since learning and sizing pass over null and undefined alike and mirrored overwrites it before any run',
          },
          {
            id: 'crush|src/explore/explore.operations.ts|search.baseOf|1|twin',
            basis: '05671781388f573f014d6c7286ed427637afd486c49e7a2ec8eeefa962ada166',
            reason: 'speed only: a base that keeps its second side lets edits land there, and mirrored overwrites that side with the first before every run, so those edits only cost time',
          },
          {
            id: "tell|src/explore/explore.operations.ts|search.runOn|0|'stopped'",
            basis: 'cc0f6718f2d43a8ffea847430792a8a1310722ea0e87084f27cc6cf07cf609da',
            reason: 'no change: a spent search reads no answer, since its callers check only for failed or discarded and its loop ends on the spent flag, so stopped and an empty answer both read as neither',
          },
          {
            id: "behavior|src/explore/explore.operations.ts|search.runOn|0|'stopped'",
            basis: '48d9140cf99a287517df628c20b2359ad8e61e2886f9c205ae6b8fc8e1b62d2e',
            reason: 'no change: a spent search reads no answer, since its callers check only for failed or discarded and its loop ends on the spent flag, so any answer there reads as neither',
          },
          {
            id: 'behavior|src/explore/explore.operations.ts|search.baseOf|0|null',
            basis: 'e68ef1cecad87efc98b379e70276f92542c18641876fa9014538ced1c0077bbf',
            reason: 'no change: the second side of a base is never read, since learning and sizing pass over null and undefined alike and mirrored overwrites it before any run',
          },
        ],
      },
    },
    () => {
      // Every input the property saw, in order, as JSON, under the lowest draws.
      const triedUnderLowest = (target: Omit<Target, 'property' | 'counts'>): string[] => {
        const tried: string[] = []
        const property = (input: object): Verdict => {
          tried.push(JSON.stringify(input))
          return 'passed'
        }
        const whole: Target = { ...target, property, counts: new Map() }
        search({ target: whole, random: lowest().random, limitMs: 1, now: stoppedAfter(256) })
        return tried
      }

      it('tries every twin input with its second side a copy of its first', { meta: { steps: 21983, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
        // Arrange
        const twin = { first: 'left', second: 'right', related: (): boolean => true }

        // Act
        const tried = triedUnderLowest({ seeds: [{ left: { a: 1 }, right: { a: 2 } }], twin })

        // Assert
        expect(tried.slice(0, 2)).toEqual(['{"left":{"a":1},"right":{"a":1}}', '{"left":{"a":1},"right":{"a":1}}'])
      })

      it('learns which fields are tags from every seed before keeping any tagged object as a donor', { meta: { steps: 37823, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
        // Act
        const tried = triedUnderLowest({ seeds: [{ op: { kind: 'add', n: 1 } }, { op: { kind: 'neg' } }] })

        // Assert
        expect(tried[2]).toEqual('{"op":{"kind":"add","n":1}}')
      })
    },
  )

  describe('budgets', () => {
    it('edits a kept input from a previous slice', { meta: { steps: 416 } }, () => {
      const values: number[] = []
      const counts = new Map<string, number>()
      const property = (input: object): Verdict => {
        const n = Number(readAt(input, 'n'))
        values.push(n)
        if (n > 1) counts.set('new path', 1)
        return 'passed'
      }
      const random = {
        int: (min: number, max: number): number => (max === 8 ? 8 : min < 0 ? 1 : min),
        pick: <T>(items: readonly T[]): T => itemAt(items, items.length - 1),
      }
      const resume = searchOf({ target: { seeds: [{ n: 1 }], property, counts }, random })
      for (const runs of [2, 1]) {
        let left = runs
        resume({ limitMs: 10, now: tickingClock(), takeRun: () => left-- > 0 })
      }
      expect(values).toEqual([1, 2, 3])
    })
    it('resumes at the next seed when the first slice runs out of calls', { meta: { steps: 198 } }, () => {
      const values: unknown[] = []
      const property = (input: object): Verdict => {
        values.push(readAt(input, 'n'))
        return 'passed'
      }
      const resume = searchOf({ target: { seeds: [{ n: 1 }, { n: 2 }], property, counts: new Map() }, random: seeded(1) })
      for (let slice = 0; slice < 2; slice++) {
        let left = 1
        resume({ limitMs: 10, now: tickingClock(), takeRun: () => left-- > 0 })
      }
      expect(values).toEqual([1, 2])
    })
    it('stops issuing calls when a shared run budget is exhausted', { meta: { steps: 417 } }, () => {
      let remaining = 3
      let calls = 0
      const takeRun = (): boolean => remaining-- > 0
      const property = (): Verdict => {
        calls++
        return 'passed'
      }
      const target: Target = { seeds: [{ value: 1 }], property, counts: new Map() }
      const inputs = { target, random: seeded(1), limitMs: 10, now: tickingClock(), takeRun }

      search(inputs)
      search(inputs)

      expect(calls).toBe(3)
    })

    it('gives all 31 exports time when earlier targets spend none', { meta: { steps: 0 } }, () => {
      const shares = Array.from({ length: 31 }, (_, index) => shareOf({ leftMs: 3200, count: 31 - index }))
      expect(shares.every((share) => share > 0)).toBe(true)
      expect(shares.at(-1)).toBe(3200)
    })

    it('splits what is left evenly over the targets still to search', { meta: { steps: 0 } }, () => {
      expect(shareOf({ leftMs: 900, count: 3 })).toBe(300)
    })
  })
})
