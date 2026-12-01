import { describe, expect, it } from 'vite-plus/test'
import { copyOf, fieldOf, holderKeyOf, isHolder, isIndex, keysOf, leafPathsOf, merged, readsOf, sizeOf, valueAtPath, withAt } from './reads.ts'
import { readAt } from './reads.testing.ts'

describe('All Reads Tests', () => {
  describe(
    'holders',
    {
      meta: {
        justifies: [
          {
            id: 'same-result|src/explore/utils/reads.ts|isHolder|0|Array.isArray(value)',
            basis: '117e4d5f1b9fff56da3c21125327dd9ccd140013cc66f3b533d169ceae0365fd',
            reason: 'an array and a plain object are both holders, and null and a primitive are both none, so each pair gives one answer by design',
          },
          {
            id: "same-result|src/explore/utils/reads.ts|isHolder|0|typeof value !== 'object'",
            basis: 'd215268f5fae890607ea934c395a284a191e76208d0894f36e803aa2867f3828',
            reason: 'an array and a plain object are both holders, and null and a primitive are both none, so each pair gives one answer by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|isHolder|0|value === null',
            basis: 'b39df954338cf3573c704d731d8fc8d8ffeb678c13f8b3528ce3f67690f9e6a4',
            reason: 'an array and a plain object are both holders, and null and a primitive are both none, so each pair gives one answer by design',
          },
        ],
      },
    },
    () => {
      it('counts an object and an array as holders, and null as none', { meta: { steps: 13 } }, () => {
        expect([isHolder({}), isHolder([]), isHolder(null), isHolder(1)]).toEqual([true, true, false, false])
      })

      it('counts a Set, a Map, a Date and a class instance as one value, never a holder an edit walks into', { meta: { steps: 25 } }, () => {
        expect([isHolder(new Set([1])), isHolder(new Map()), isHolder(new Date(0)), isHolder(new URL('https://a.b')), isHolder(Object.create(null))]).toEqual([false, false, false, false, true])
      })

      it('reads a field of a holder, and nothing of null or a number', { meta: { steps: 15 } }, () => {
        expect([fieldOf({ a: 1 }, 'a'), fieldOf(null, 'a'), fieldOf(1, 'toFixed')]).toEqual([1, undefined, undefined])
      })

      it('lists the own keys of an object', { meta: { steps: 0 } }, () => {
        expect(keysOf({ a: 1, b: 2 })).toEqual(['a', 'b'])
      })

      it('copies an array as an array and an object as an object, leaving the original as it was', { meta: { steps: 2 } }, () => {
        // Arrange
        const array = [1]
        const object = { a: 1 }

        // Act
        const copies = [copyOf(array), copyOf(object)]

        // Assert
        expect([copies, Array.isArray(copies[0]), copies[0] === array, copies[1] === object]).toEqual([[[1], { a: 1 }], true, false, false])
      })
    },
  )

  describe('read trees', () => {
    it('records the string keys a run read at each object, and the objects it reached through them', { meta: { steps: 13 } }, () => {
      // Arrange
      const value = { a: { b: 1, c: 2 }, d: 3, e: 4 }

      // Act
      const tree = readsOf(value, (proxied) => readAt(readAt(proxied, 'a'), 'b'))

      // Assert
      expect([[...tree.keys], [...tree.children.keys()], [...(tree.children.get('a')?.keys ?? [])]]).toEqual([['a'], ['a'], ['b']])
    })

    it('reads a nested object through one child however often the run reaches it, keeping every key read through it', { meta: { steps: 26 } }, () => {
      // Arrange
      const value = { a: { b: 1, c: 2 } }

      // Act
      const tree = readsOf(value, (proxied) => [readAt(readAt(proxied, 'a'), 'b'), readAt(readAt(proxied, 'a'), 'c')])

      // Assert
      expect([tree.children.size, [...(tree.children.get('a')?.keys ?? [])]]).toEqual([1, ['b', 'c']])
    })

    it('hands the run the values themselves, a number unwrapped and a symbol key unrecorded', { meta: { steps: 6 } }, () => {
      // Arrange
      const value = { n: 5, [Symbol.iterator]: 1 }
      let seen: unknown[] = []

      // Act
      const tree = readsOf(value, (proxied) => {
        seen = [readAt(proxied, 'n'), readAt(proxied, Symbol.iterator)]
      })

      // Assert
      expect([seen, [...tree.keys]]).toEqual([[5, 1], ['n']])
    })
  })

  describe('merging', () => {
    it('joins the keys and children of two read trees', { meta: { steps: 49 } }, () => {
      // Arrange
      const first = readsOf({ a: { x: 1 }, b: 1 }, (proxied) => readAt(readAt(proxied, 'a'), 'x'))
      const second = readsOf({ a: { y: 1 }, b: 1 }, (proxied) => [readAt(proxied, 'b'), readAt(readAt(proxied, 'a'), 'y')])

      // Act
      const tree = merged(first, second)

      // Assert
      expect([[...(tree?.keys ?? [])].toSorted(), [...(tree?.children.get('a')?.keys ?? [])].toSorted()]).toEqual([
        ['a', 'b'],
        ['x', 'y'],
      ])
    })

    it('keeps the one tree when the other is missing', { meta: { steps: 15 } }, () => {
      // Arrange
      const only = readsOf({ a: 1 }, (proxied) => readAt(proxied, 'a'))

      // Act & Assert
      expect([merged(only, undefined), merged(undefined, only), merged(undefined, undefined)]).toEqual([only, only, undefined])
    })

    it('keeps a child only one tree reached', { meta: { steps: 24 } }, () => {
      // Arrange
      const first = readsOf({ a: { x: 1 } }, (proxied) => readAt(readAt(proxied, 'a'), 'x'))
      const second = readsOf({ a: { x: 1 } }, () => 0)

      // Act
      const tree = merged(first, second)

      // Assert
      expect([...(tree?.children.get('a')?.keys ?? [])]).toEqual(['x'])
    })
  })

  describe(
    'paths',
    {
      meta: {
        justifies: [
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|0|Array.isArray(value)',
            basis: '394c71640ce2f8a40dad5a78cd4d93a3e8abfa2829d813157a52d12f605720d0',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|0|field.done',
            basis: 'd5549f47f9180266c3136bcfcdf0d26aa0e2c4f64604d490c7a785f8191359bb',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|1|Array.isArray(value)',
            basis: '6c275f340a961367ec6358d915bdd8152c2fa5a1c93f211fe44702961b28a1f6',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|1|field.done',
            basis: '4b0c2e9d794cb22dd1ab7b2575a1b244ac376cb9908ac317657a10c4ab421208',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|2|Array.isArray(value)',
            basis: '8b2c99338950744081e323c9c110a98970be64a22a1bc5707b090408bc1264f4',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|2|field.done',
            basis: 'bafbc9ffe338e1e93b470c5362d7524b9f0eb0a5209315dc8f5481477e5e07f9',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|3|Array.isArray(value)',
            basis: '12450d26248c8ab3eeb7d0e89380d84e7e0a8b4a1625bb7b176777d3aa004f9e',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|3|field.done',
            basis: '054b28c5915d02e5c05b93f95cce3b82bfde24a7df39881b3a59506af5ff9e95',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|4|Array.isArray(value)',
            basis: 'fe0a9f72d2cdf0dec08cd62c86f52a26556bf0709f7ff75dcb1d0b1a030aa64c',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|4|field.done',
            basis: '2c8fd01c1145d7cf69bfb983f734ef4684eff03c9358821fe23c2cb574de4b96',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|0|!isHolder(inner)',
            basis: 'ce2551b65f5db330702ce0f615a4d1f1748336a3aa6fefde92addc0f808f1b14',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
          {
            id: 'same-result|src/explore/utils/reads.ts|sizeOf|1|!isHolder(inner)',
            basis: '11b7948ed734da6654007fe1ffef954dbf8ec1dbd394388adba56f15137e9101',
            reason: 'a size counts fields, so inputs of different shapes holding as many fields count alike by design',
          },
        ],
      },
    },
    () => {
      it('lists the path to every number and string a run read, in the order it first read each key, a boolean and an array length aside', { meta: { steps: 99 } }, () => {
        // Arrange
        const value = { n: 1, s: 'a', flag: true, list: [{ k: 2 }], skipped: 3 }
        const tree = readsOf(value, (proxied) => {
          const list = readAt(proxied, 'list')
          return [readAt(proxied, 'n'), readAt(proxied, 's'), readAt(proxied, 'flag'), readAt(list, 'length'), readAt(readAt(list, '0'), 'k')]
        })

        // Act
        const paths = leafPathsOf(value, tree, [], [])

        // Assert
        expect(paths).toEqual([['list', '0', 'k'], ['n'], ['s']])
      })

      it('lists no path below an object the run read but never entered', { meta: { steps: 20 } }, () => {
        // Arrange
        const value = { a: { b: 1 } }
        const tree = readsOf(value, (proxied) => readAt(proxied, 'a'))

        // Act
        const paths = leafPathsOf(value, tree, [], [])

        // Assert
        expect(paths).toEqual([])
      })

      it('reads the value at a path, and nothing past a missing field', { meta: { steps: 26 } }, () => {
        expect([valueAtPath({ a: [{ b: 4 }] }, ['a', '0', 'b']), valueAtPath({ a: 1 }, ['x', 'y'])]).toEqual([4, undefined])
      })

      it('replaces the field at a path, copying only the objects along it', { meta: { steps: 18 } }, () => {
        // Arrange
        const side = { z: 1 }
        const value = { a: { b: 1, c: 2 }, side }

        // Act
        const changed = withAt(value, ['a', 'b'], 0, (holder, key) => Number(fieldOf(holder, key)) + 10)

        // Assert
        expect([changed, value.a.b, readAt(changed, 'side') === side]).toEqual([{ a: { b: 11, c: 2 }, side: { z: 1 } }, 1, true])
      })

      it('replaces a field three levels down, stepping each level of the path in turn', { meta: { steps: 21, answers: 'tell|src/explore/utils/reads.ts|withAt|2|depth + 1' } }, () => {
        // Act
        const changed = withAt({ a: { b: { c: 1 } } }, ['a', 'b', 'c'], 0, () => 9)

        // Assert
        expect(changed).toEqual({ a: { b: { c: 9 } } })
      })

      it('replaces an element of an array, keeping it an array', { meta: { steps: 12 } }, () => {
        // Act
        const changed = withAt({ list: [1, 2] }, ['list', '1'], 0, () => 9)

        // Assert
        expect([changed, Array.isArray(readAt(changed, 'list'))]).toEqual([{ list: [1, 9] }, true])
      })

      it('tells an index key from a name', { meta: { steps: 0 } }, () => {
        expect([isIndex('0'), isIndex('12'), isIndex('a')]).toEqual([true, true, false])
      })

      it('names the nearest named holder a path passes through, past its indices', { meta: { steps: 12 } }, () => {
        expect([holderKeyOf(['items', '0', '1']), holderKeyOf(['a', 'b']), holderKeyOf(['0'])]).toEqual(['items', 'b', '0'])
      })

      it('counts a value and every field nested in it', { meta: { steps: 62 } }, () => {
        expect([sizeOf({}), sizeOf({ a: 1 }), sizeOf({ a: { b: 1, c: [1, 2] } })]).toEqual([1, 2, 6])
      })

      it('counts a deeply nested input without using the call stack', { meta: { steps: 260004, stepsReason: 'only an input deeper than recursion survives shows the count keeps its own stack' } }, () => {
        let input: object = {}
        for (let depth = 0; depth < 20_000; depth++) input = { child: input }
        expect(sizeOf(input)).toBe(20_001)
      })

      it('treats a cyclic input as unbounded and still counts shared fields at each occurrence', { meta: { steps: 54 } }, () => {
        const cyclic: { child?: object } = {}
        cyclic.child = cyclic
        const shared = { count: 1 }
        expect([sizeOf(cyclic), sizeOf({ left: shared, right: shared })]).toEqual([Infinity, 5])
      })
    },
  )

  describe('merging second trees', () => {
    it('merges every child both trees reached, past the first', { meta: { steps: 84 } }, () => {
      // Arrange
      const value = { a: { x: 1 }, b: { y: 1 } }
      const run = (proxied: object): unknown[] => [readAt(readAt(proxied, 'a'), 'x'), readAt(readAt(proxied, 'b'), 'y')]

      // Act
      const tree = merged(readsOf(value, run), readsOf(value, run))

      // Assert
      expect([...(tree?.children.get('b')?.keys ?? [])]).toEqual(['y'])
    })

    it('keeps a child only the second tree reached', { meta: { steps: 23 } }, () => {
      // Arrange
      const first = readsOf({ a: { x: 1 } }, () => 0)
      const second = readsOf({ a: { x: 1 } }, (proxied) => readAt(readAt(proxied, 'a'), 'x'))

      // Act
      const tree = merged(first, second)

      // Assert
      expect([...(tree?.children.get('a')?.keys ?? [])]).toEqual(['x'])
    })
  })
})
