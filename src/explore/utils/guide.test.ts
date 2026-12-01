import { describe, expect, it } from 'vite-plus/test'
import { bothSidesOf, firstSideOf, fitsSize, readPathsOf, sizeLimitOf, twinReadsOf } from './guide.ts'
import { readsOf } from './reads.ts'
import { readAt } from './reads.testing.ts'

describe('All Guide Tests', () => {
  describe('twin reads', () => {
    it('counts what a run read of the second side as read of the first, and drops the second', { meta: { steps: 34 } }, () => {
      // Arrange
      const reads = readsOf({ left: { a: 1, b: 2 }, right: { a: 1, b: 2 } }, (proxied) => [readAt(readAt(proxied, 'left'), 'a'), readAt(readAt(proxied, 'right'), 'b')])

      // Act
      const first = firstSideOf(reads, 'left', 'right')

      // Assert
      expect([[...first.keys], [...first.children.keys()], [...(first.children.get('left')?.keys ?? [])].toSorted()]).toEqual([['left'], ['left'], ['a', 'b']])
    })

    it('keeps a first side the run read alone, and one it read only through the second', { meta: { steps: 39 } }, () => {
      // Arrange
      const onlyFirst = readsOf({ left: { a: 1 }, right: { a: 1 } }, (proxied) => readAt(readAt(proxied, 'left'), 'a'))
      const onlySecond = readsOf({ left: { a: 1 }, right: { a: 1 } }, (proxied) => readAt(readAt(proxied, 'right'), 'a'))

      // Act
      const firsts = [firstSideOf(onlyFirst, 'left', 'right'), firstSideOf(onlySecond, 'left', 'right')]

      // Assert
      expect(firsts.map((each) => Array.from(each.children.get('left')?.keys ?? []))).toEqual([['a'], ['a']])
    })

    it('joins what a relation read of both sides into one tree', { meta: { steps: 30 } }, () => {
      // Arrange
      const reads = readsOf({ left: { a: 1, b: 2 }, right: { a: 1, b: 2 } }, (proxied) => [readAt(readAt(proxied, 'left'), 'a'), readAt(readAt(proxied, 'right'), 'b')])

      // Act
      const both = bothSidesOf(reads, 'left', 'right')

      // Assert
      expect([...(both?.keys ?? [])].toSorted()).toEqual(['a', 'b'])
    })
  })

  describe('sizes', () => {
    it('allows twice the size of the largest seed', { meta: { steps: 42 } }, () => {
      expect(sizeLimitOf([{ a: 1 }, { a: { b: 1, c: 2 } }])).toBe(8)
    })

    it('fits a value as large as the limit, and no larger', { meta: { steps: 22 } }, () => {
      expect([fitsSize({ a: 1 }, 2), fitsSize({ a: 1 }, 1)]).toEqual([true, false])
    })
  })

  describe('reads beside the two sides', () => {
    it('keeps the keys a run read beside the two sides', { meta: { steps: 26 } }, () => {
      // Arrange
      const reads = readsOf({ left: { a: 1 }, right: { a: 1 }, extra: 1 }, (proxied) => [readAt(proxied, 'extra'), readAt(readAt(proxied, 'left'), 'a')])

      // Act
      const first = firstSideOf(reads, 'left', 'right')

      // Assert
      expect([...first.keys].toSorted()).toEqual(['extra', 'left'])
    })

    it('names no first side when the run read neither side', { meta: { steps: 11 } }, () => {
      // Arrange
      const reads = readsOf({ left: { a: 1 }, right: { a: 1 }, extra: 1 }, (proxied) => readAt(proxied, 'extra'))

      // Act
      const first = firstSideOf(reads, 'left', 'right')

      // Assert
      expect([[...first.keys], first.children.size]).toEqual([['extra'], 0])
    })

    it('allows nothing when there is no seed', { meta: { steps: 0 } }, () => {
      expect(sizeLimitOf([])).toBe(0)
    })
  })

  describe('read paths', () => {
    it('reads the paths a run of the mirrored base read, counting the second side as the first', { meta: { steps: 42 } }, () => {
      // Arrange
      const property = (input: object): unknown => readAt(readAt(input, 'right'), 'a')
      const pathsOf = readPathsOf({ property, mirrored: (base) => ({ ...base, right: readAt(base, 'left') }), twin: { first: 'left', second: 'right' } })

      // Act & Assert
      expect(pathsOf({ left: { a: 1 }, right: null })).toEqual([['left', 'a']])
    })

    it('runs the property once per base, handing back the paths it kept', { meta: { steps: 18 } }, () => {
      // Arrange
      let runs = 0
      const property = (input: object): unknown => {
        runs++
        return readAt(input, 'a')
      }
      const pathsOf = readPathsOf({ property, mirrored: (base) => base, twin: undefined })
      const base = { a: 1 }

      // Act
      const both = [pathsOf(base), pathsOf(base)]

      // Assert
      expect([both, runs]).toEqual([[[['a']], [['a']]], 1])
    })
  })

  describe('twin plans', () => {
    it('joins what the relation read of both sides of a mirrored input', { meta: { steps: 30 } }, () => {
      // Arrange
      const related = (input: object): boolean => readAt(readAt(input, 'left'), 'a') === readAt(readAt(input, 'right'), 'b')
      const twin = { first: 'left', second: 'right', related }

      // Act
      const read = twinReadsOf({ twin, mirrored: (base) => ({ ...base, right: readAt(base, 'left') }) })({ left: { a: 1, b: 1, c: 1 }, right: null })

      // Assert
      expect([[...(read?.keys ?? [])].toSorted()]).toEqual([['a', 'b']])
    })
  })
})
