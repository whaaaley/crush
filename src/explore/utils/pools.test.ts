import { describe, expect, it } from 'vite-plus/test'
import { parseSync } from 'oxc-parser'
import { type Pools, poolLimit, poolsOf } from './pools.ts'
import { holderKeyOf } from './reads.ts'
import { recorded, scripted, seeded } from './draws.testing.ts'

describe('All Pools Tests', () => {
  it('keeps distinct AST labels when another pair of node types shares a shape', { meta: { steps: 2259, stepsReason: 'it parses source, which the lighter tests skip' } }, () => {
    const labelOf = (source: string): boolean => {
      const pools = poolsOf(scripted([]))
      pools.learnInput(Object.fromEntries([parseSync('seed.ts', source).program].entries()))
      return pools.isTag('expression', 'type')
    }
    expect([labelOf('a + b; c && d'), labelOf('a?.b; a.b'), labelOf('a?.b; a.b; a + b; c && d')]).toEqual([false, true, true])
  })

  it('keeps an AST node type as a label even when an optional field is absent', { meta: { steps: 339 } }, () => {
    const { program } = parseSync('seed.ts', 'const name: string = value; fn()')
    const [declaration, statement] = program.body
    expect(declaration?.type).toBe('VariableDeclaration')
    expect(statement?.type).toBe('ExpressionStatement')
    if (declaration?.type !== 'VariableDeclaration' || statement?.type !== 'ExpressionStatement') return
    const id = declaration.declarations[0]?.id
    expect(id?.type).toBe('Identifier')
    if (id?.type !== 'Identifier') return
    const { typeAnnotation: _optional, ...withoutAnnotation } = id
    const pools = poolsOf(scripted([]))
    for (const node of [id, withoutAnnotation, statement.expression]) pools.learnInput({ node })

    expect(pools.isTag('node', 'type')).toBe(true)
  })

  it('learns an exported call argument under the same holder key edits use', { meta: { steps: 256 } }, () => {
    const pools = poolsOf(scripted([0]))
    const { program } = parseSync('seed.ts', 'fn()')
    pools.learnInput(Object.fromEntries([program].entries()))

    expect(pools.drawString('type', 'unlearned', holderKeyOf(['0']))).toBe('Program')
  })

  describe('pools', () => {
    it('keeps every number up to the limit under its key, then replaces one at random', { meta: { steps: 4360, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const draws = [3, ...Array.from({ length: poolLimit }, (_, index) => [0, index]).flat()]
      const pools = poolsOf(scripted(draws))
      for (let n = 0; n < poolLimit; n++) pools.learn({ n }, '')

      // Act
      pools.learn({ n: -1 }, '')

      // Assert
      const kept = Array.from({ length: poolLimit }, () => pools.drawNumber('n', 500))
      expect(kept).toEqual(Array.from({ length: poolLimit }, (_, index) => (index === 3 ? -1 : index)))
    })

    it('keeps a full pool at its limit with no gaps however many items replace its members', { meta: { steps: 5803, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const draws = [...Array.from({ length: 500 }, () => poolLimit - 1), 0, 0, 0, poolLimit - 1]
      const pools = poolsOf(scripted(draws))
      for (let n = 0; n < poolLimit + 500; n++) pools.learn({ n }, '')

      // Act
      const drawn = [pools.drawNumber('n', 500), pools.drawNumber('n', 500)]

      // Assert
      expect(drawn).toEqual([0, poolLimit + 499])
    })

    it('keeps each distinct string once under its key', { meta: { steps: 53 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([0, 1]))

      // Act
      for (const tier of ['a', 'a', 'b']) pools.learn({ tier }, '')

      // Assert
      expect([pools.drawString('tier', ''), pools.drawString('tier', '')]).toEqual(['a', 'b'])
    })

    it('keeps each object an array holds under the array key, learning inside it under that key too', { meta: { steps: 50 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([0, 0]))

      // Act
      pools.learn({ items: [{ n: 3 }] }, '')

      // Assert
      expect([pools.elementsOf({ items: [] }, 'items'), pools.drawNumber('n', 500)]).toEqual([[{ n: 3 }], 3])
    })

    it('learns inside a nested object under the key holding it', { meta: { steps: 33 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([0]))

      // Act
      pools.learn({ order: { tier: 'gold' } }, '')

      // Assert
      expect(pools.drawString('tier', '', 'order')).toBe('gold')
    })

    it('forgets every pool but the strings, which the second learning of the seeds starts from', { meta: { steps: 70 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([0, 5, 0]))
      pools.learn({ items: [{ n: 1, tier: 'a' }] }, '')

      // Act
      pools.forget()

      // Assert
      expect([pools.drawNumber('n', 500), pools.elementsOf({ items: [] }, 'items'), pools.donorsOf({ items: [] }, '', 'items'), pools.drawString('tier', '', 'items')]).toEqual([5, undefined, [], 'a'])
    })
  })

  describe('tags', () => {
    it('names a string field a tag once its values go with two shapes, each value with one', { meta: { steps: 61 } }, () => {
      // Arrange
      const pools = poolsOf(seeded(1))

      // Act
      pools.learn({ op: { kind: 'add', n: 1 } }, '')
      const before = pools.isTag('op', 'kind')
      pools.learn({ op: { kind: 'neg' } }, '')

      // Assert
      expect([before, pools.isTag('op', 'kind'), pools.donorsOf({ op: {} }, '', 'op')]).toEqual([false, true, [{ kind: 'neg' }]])
    })

    it('drops a tag once one of its values goes with a second shape', { meta: { steps: 89 } }, () => {
      // Arrange
      const pools = poolsOf(seeded(1))
      pools.learn({ op: { kind: 'add', n: 1 } }, '')
      pools.learn({ op: { kind: 'neg' } }, '')

      // Act
      pools.learn({ op: { kind: 'add' } }, '')

      // Assert
      expect(pools.isTag('op', 'kind')).toBe(false)
    })

    it('never names an index of arrays of strings a tag, whatever their lengths', { meta: { steps: 50 } }, () => {
      // Arrange
      const pools = poolsOf(seeded(1))

      // Act
      pools.learn({ list: ['a'] }, '')
      pools.learn({ list: ['b', 'c'] }, '')

      // Assert
      expect(pools.isTag('list', '0')).toBe(false)
    })

    it('keeps no element of an array that holds no objects', { meta: { steps: 33 } }, () => {
      // Arrange
      const pools = poolsOf(seeded(1))

      // Act
      pools.learn({ flags: [true, false] }, '')

      // Assert
      expect(pools.elementsOf({ flags: [] }, 'flags')).toBeUndefined()
    })

    it('never names a field of an array a tag', { meta: { steps: 35 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([0]))

      // Act
      pools.learn({ list: ['a', 'b'] }, '')

      // Assert
      expect([pools.isTag('list', '0'), pools.drawString('0', '', 'list')]).toEqual([false, 'a'])
    })

    it('keeps a field one shape goes with no tag', { meta: { steps: 58 } }, () => {
      // Arrange
      const pools = poolsOf(seeded(1))

      // Act
      for (const kind of ['a', 'b']) pools.learn({ op: { kind } }, '')

      // Assert
      expect(pools.isTag('op', 'kind')).toBe(false)
    })
  })

  describe('draws', () => {
    it('steps a number one either way, or draws a small one of either sign', { meta: { steps: 1993, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const pools = poolsOf(seeded(4))

      // Act
      const drawn = new Set(Array.from({ length: 600 }, () => Number(pools.drawNumber('n', 500))))

      // Assert
      expect([drawn.has(499), drawn.has(500), drawn.has(501), drawn.has(-8), drawn.has(8)]).toEqual([true, true, true, true, true])
    })

    it('draws no known number where none is known', { meta: { steps: 661 } }, () => {
      // Arrange
      const pools = poolsOf(seeded(4))

      // Act
      const drawn = Array.from({ length: 200 }, () => Number(pools.drawNumber('n', 500)))

      // Assert
      expect(drawn.every((n) => Math.abs(n - 500) <= 1 || Math.abs(n) <= 8)).toBe(true)
    })

    it('draws a string from the ones known under its key, or keeps the current one when none is known', { meta: { steps: 17 } }, () => {
      // Arrange
      const pools = poolsOf(seeded(4))
      pools.learn({ tier: 'gold' }, '')

      // Act
      const drawn = [pools.drawString('tier', 'basic'), pools.drawString('other', 'basic')]

      // Assert
      expect(drawn).toEqual(['gold', 'basic'])
    })
  })

  describe('scripted draws', () => {
    // Pools that learned 40 under `n`, drawing the given values in turn.
    const known = (draws: number[]): Pools => {
      const pools = poolsOf(scripted(draws))
      pools.learn({ n: 40 }, '')
      return pools
    }

    it('draws a small number on every roll past the known ones but the last', { meta: { steps: 45 } }, () => {
      expect([3, 5, 7].map((roll) => known([roll, -8]).drawNumber('n', 500))).toEqual([-8, -8, -8])
    })

    it('draws a known number on each of the first three rolls', { meta: { steps: 32 } }, () => {
      expect([0, 2].map((roll) => known([roll, 0]).drawNumber('n', 500))).toEqual([40, 40])
    })

    it('draws a small number on a known roll when nothing is known under the key', { meta: { steps: 12 } }, () => {
      expect(poolsOf(scripted([2, 6])).drawNumber('n', 500)).toBe(6)
    })

    it('steps the current number by the draw on the last roll', { meta: { steps: 30 } }, () => {
      expect([-1, 1].map((step) => known([8, step]).drawNumber('n', 500))).toEqual([499, 501])
    })

    it('draws a string from those known under its key by the draw', { meta: { steps: 33 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([1]))
      for (const tier of ['a', 'b']) pools.learn({ tier }, '')

      // Act & Assert
      expect(pools.drawString('tier', 'x')).toBe('b')
    })
  })

  describe('draw ranges', () => {
    it('rolls from zero to eight, then steps from minus one to one or draws a small one from minus eight to eight', { meta: { steps: 22 } }, () => {
      // Arrange
      const step = recorded([8, 0])
      const small = recorded([7, 0])

      // Act
      poolsOf(step.random).drawNumber('n', 5)
      poolsOf(small.random).drawNumber('n', 5)

      // Assert
      expect([step.asked, small.asked]).toEqual([
        [
          [0, 8],
          [-1, 1],
        ],
        [
          [0, 8],
          [-8, 8],
        ],
      ])
    })

    it('replaces a member of a full pool over every slot it holds', { meta: { steps: 1288, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const { random, asked } = recorded([0])
      const pools = poolsOf(random)
      for (let n = 0; n < poolLimit; n++) pools.learn({ n }, '')

      // Act
      pools.learn({ n: -1 }, '')

      // Assert
      expect(asked).toEqual([[0, poolLimit - 1]])
    })

    it('tells objects apart by their keys, not by their keys run together', { meta: { steps: 64 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([]))

      // Act
      pools.learn({ op: { kind: 'a', ab: 1 } }, '')
      pools.learn({ op: { kind: 'b', a: 1, b: 1 } }, '')

      // Assert
      expect(pools.isTag('op', 'kind')).toBe(true)
    })

    it('learns every string an array holds, past the first', { meta: { steps: 35 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([0]))

      // Act
      pools.learn({ list: ['a', 'b'] }, '')

      // Assert
      expect(pools.drawString('1', '', 'list')).toEqual('b')
    })
  })

  describe('inputs', () => {
    it('learns an input under the root key, so a tag on its top level is known as one', { meta: { steps: 31 } }, () => {
      // Arrange
      const pools = poolsOf(scripted([]))

      // Act
      for (const each of [{ kind: 'add', n: 1 }, { kind: 'neg' }]) pools.learnInput(each)

      // Assert
      expect(pools.isTag(holderKeyOf([]), 'kind')).toBe(true)
    })
  })
})
