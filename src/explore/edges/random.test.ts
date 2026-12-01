import { describe, expect, it } from 'vite-plus/test'
import { seededDraw } from './random.ts'

describe('All Random Tests', () => {
  it('draws the sequence seed 1 has always drawn, so a seed given to explore repeats a run on any machine and version', { meta: { steps: 0 } }, () => {
    // Arrange
    const random = seededDraw(1)

    // Act
    const drawn = Array.from({ length: 6 }, () => random(0, 0xffffffff))

    // Assert
    expect(drawn).toEqual([2442144158, 3238099751, 3819917871, 2104621829, 2021136066, 4223536128])
  })

  it('draws the same integers from the same seed', { meta: { steps: 0 } }, () => {
    // Arrange
    const first = seededDraw(7)
    const second = seededDraw(7)

    // Act
    const drawn = [first(0, 1000), first(0, 1000), first(0, 1000)]

    // Assert
    expect([second(0, 1000), second(0, 1000), second(0, 1000)]).toEqual(drawn)
  })

  it('draws other integers from another seed', { meta: { steps: 0 } }, () => {
    // Arrange
    const first = seededDraw(7)
    const second = seededDraw(8)

    // Act
    const drawn = Array.from({ length: 8 }, () => first(0, 1_000_000))

    // Assert
    expect(Array.from({ length: 8 }, () => second(0, 1_000_000))).not.toEqual(drawn)
  })

  it('keeps every integer within its inclusive bounds and reaches both ends', { meta: { steps: 0 } }, () => {
    // Arrange
    const random = seededDraw(1)

    // Act
    const drawn = new Set(Array.from({ length: 400 }, () => random(-2, 2)))

    // Assert
    expect([...drawn].toSorted((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2])
  })

  it('picks only items the list holds', { meta: { steps: 0 } }, () => {
    // Arrange
    const random = seededDraw(3)

    // Act
    const picked = new Set(Array.from({ length: 100 }, () => ['a', 'b'][random(0, 1)]))

    // Assert
    expect(picked).toEqual(new Set(['a', 'b']))
  })
})
