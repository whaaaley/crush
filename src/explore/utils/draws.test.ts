import { describe, expect, it } from 'vite-plus/test'
import { drawsOf } from './draws.ts'
import { lowest, recorded, ruled } from './draws.testing.ts'

describe('All Draws Tests', () => {
  describe('picks', () => {
    it('picks the item a draw over every index names', { meta: { steps: 1 } }, () => {
      // Arrange
      const asked: [number, number][] = []
      const random = drawsOf((min, max) => {
        asked.push([min, max])
        return max
      })

      // Act
      const picked = random.pick(['a', 'b', 'c'])

      // Assert
      expect([picked, asked]).toEqual(['c', [[0, 2]]])
    })
  })

  describe('test draws', () => {
    it('keeps every range asked, in order, from the first', { meta: { steps: 0 } }, () => {
      // Arrange
      const { random, asked } = lowest()

      // Act
      random.int(1, 3)
      random.int(-2, 0)

      // Assert
      expect(asked).toEqual([
        [1, 3],
        [-2, 0],
      ])
    })

    it('holds a ruled draw inside the range asked', { meta: { steps: 0 } }, () => {
      // Arrange
      const { random } = ruled(() => 99)

      // Act & Assert
      expect([random.int(0, 5), random.int(200, 300)]).toEqual([5, 200])
    })

    it('refuses a scripted draw once the script runs out', { meta: { steps: 1 } }, () => {
      // Arrange
      const { random } = recorded([])

      // Act & Assert
      expect(() => random.int(0, 1)).toThrow('no scripted draw left for 0..1')
    })

    it('refuses a scripted value below or above the range asked', { meta: { steps: 7 } }, () => {
      // Arrange
      const { random } = recorded([-1, 2])

      // Act & Assert
      expect(() => random.int(0, 1)).toThrow('scripted draw -1 outside 0..1')
      expect(() => random.int(0, 1)).toThrow('scripted draw 2 outside 0..1')
    })
  })
})
