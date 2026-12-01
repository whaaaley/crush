import { describe, expect, it } from 'vite-plus/test'
import { checksOf, type StressSite, stressesOf } from './stresses.operations.ts'

const siteOf = (key: string, check: string, catcher: string | null): StressSite => ({ key, check, status: catcher ? 'caught' : 'survived', catcher })

describe('stressesOf', () => {
  it('counts each test that first caught a site of the check once, beside its caught sites out of all', { meta: { steps: 12 } }, () => {
    // Arrange
    const sites = [siteOf('a', 'EqualityOperator', 't1'), siteOf('b', 'EqualityOperator', 't1'), siteOf('c', 'EqualityOperator', 't2'), siteOf('d', 'EqualityOperator', null)]

    // Act
    const rows = stressesOf({ sites, justified: new Set() })

    // Assert
    expect(rows).toEqual([{ check: 'EqualityOperator', cases: 2, caught: 3, mutants: 4 }])
  })

  it('leaves a justified site out of its row', { meta: { steps: 4 } }, () => {
    // Arrange
    const sites = [siteOf('a', 'forkMutants', 't1'), siteOf('b', 'forkMutants', null)]

    // Act
    const rows = stressesOf({ sites, justified: new Set(['b']) })

    // Assert
    expect(rows).toEqual([{ check: 'forkMutants', cases: 1, caught: 1, mutants: 1 }])
  })

  it('orders the rows most tests first, then by name', { meta: { steps: 15 } }, () => {
    // Arrange
    const sites = [siteOf('a', 'StringLiteral', 't1'), siteOf('b', 'BooleanLiteral', 't1'), siteOf('c', 'forkMutants', 't1'), siteOf('d', 'forkMutants', 't2')]

    // Act
    const rows = stressesOf({ sites, justified: new Set() })

    // Assert
    expect(rows.map(({ check }) => check)).toEqual(['forkMutants', 'BooleanLiteral', 'StringLiteral'])
  })

  it('orders names of equal tests by code unit, as SQLite reads a saved run back', { meta: { steps: 8 } }, () => {
    // Arrange
    const sites = [siteOf('a', 'forkMutants', 't1'), siteOf('b', 'Regex', 't1')]

    // Act
    const rows = stressesOf({ sites, justified: new Set() })

    // Assert
    expect(rows.map(({ check }) => check)).toEqual(['Regex', 'forkMutants'])
  })
})

describe('checksOf', () => {
  it("names a switch's row by its mutator and a crush's by forkMutants", { meta: { steps: 1 } }, () => {
    // Act
    const checks = checksOf([{ switches: [{ key: 's', mutator: 'Regex' }], crushes: [{ key: 'c' }] }])

    // Assert
    expect([...checks]).toEqual([
      ['s', 'Regex'],
      ['c', 'forkMutants'],
    ])
  })

  it("names an outcome switch's row outcomes, grouping that mutator's switches", { meta: { steps: 1 } }, () => {
    // Act
    const checks = checksOf([{ switches: [{ key: 'o', mutator: 'Outcome' }], crushes: [] }])

    // Assert
    expect(checks.get('o')).toBe('outcomes')
  })
})
