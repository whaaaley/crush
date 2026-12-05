import { beforeAll, describe, expect, it } from 'vite-plus/test'
import { basisOf, duplicateOf, justifiedOf, refreshedSourceOf } from './justify.operations.ts'

const id = "reach|src/a.ts|f|0|x = ''"
const question = { id, file: 'src/a.ts', sites: ['s1'] }
const sourceHashes = new Map([['src/a.ts', 'a1']])
const bases = new Map([['s1', new Set(['loaded1'])]])
let current = ''
let entry = { id, basis: '', reason: 'split always gives a line' }
beforeAll(() => {
  current = basisOf({ question, sourceHashes, bases })
  entry = { id, basis: current, reason: 'split always gives a line' }
})

describe('basisOf', () => {
  it('moves when the question source changes', { meta: { steps: 3 } }, () => {
    expect(basisOf({ question, sourceHashes: new Map([['src/a.ts', 'a2']]), bases })).not.toBe(current)
  })

  it('moves when a file its verdict read changes, though its own source keeps its text', { meta: { steps: 3 } }, () => {
    expect(basisOf({ question, sourceHashes, bases: new Map([['s1', new Set(['loaded2'])]]) })).not.toBe(current)
  })

  it('rests on the source alone for a site no verdict judged', { meta: { steps: 6 } }, () => {
    expect(basisOf({ question, sourceHashes, bases: new Map() })).toBe(basisOf({ question, sourceHashes, bases: new Map([['s1', new Set()]]) }))
  })
})

describe('justifiedOf', () => {
  it('accepts an entry carrying the basis its question rests on now', { meta: { steps: 7 } }, () => {
    expect(justifiedOf({ entries: [entry], questions: [question], sourceHashes, bases }).accepted).toEqual([{ ...entry, current }])
  })

  it('asks again once the basis moved, printing the basis to set', { meta: { steps: 10 } }, () => {
    // Arrange
    const moved = new Map([['s1', new Set(['loaded2'])]])

    // Act
    const justified = justifiedOf({ entries: [entry], questions: [question], sourceHashes, bases: moved })

    // Assert
    expect([justified.accepted, justified.stale]).toEqual([[], [{ ...entry, current: basisOf({ question, sourceHashes, bases: moved }) }]])
  })

  it('names an entry whose question crush no longer asks, as after its code changed', { meta: { steps: 2 } }, () => {
    expect(justifiedOf({ entries: [entry], questions: [], sourceHashes, bases }).problems).toEqual([{ id, problem: 'names no question crush asks, so remove this meta.justifies entry' }])
  })

  it('justifies nothing when no describe lists an entry', { meta: { steps: 1 } }, () => {
    expect(justifiedOf({ entries: [], questions: [question], sourceHashes, bases })).toEqual({ accepted: [], stale: [], problems: [] })
  })

  it('judges the entries after one naming no question', { meta: { steps: 8 } }, () => {
    // Arrange
    const unknown = { id: 'reach|src/b.ts|g|0|y', basis: current, reason: 'never read' }

    // Act
    const justified = justifiedOf({ entries: [unknown, entry], questions: [question], sourceHashes, bases })

    // Assert
    expect([justified.problems.length, justified.accepted.length]).toEqual([1, 1])
  })
})

describe('duplicateOf', () => {
  it('names the two describes that justify one question', { meta: { steps: 3 } }, () => {
    const paths = ['src/a.test.ts::first', 'src/b.test.ts::second']
    const duplicate = duplicateOf(paths.map((path) => ({ ...entry, path })))
    expect(duplicate).toEqual({ id, paths })
  })

  it('finds nothing when every id is justified once', { meta: { steps: 2 } }, () => {
    const duplicate = duplicateOf([{ ...entry, path: 'src/a.test.ts::first' }])
    expect(duplicate).toBeNull()
  })
})

describe('refreshedSourceOf', () => {
  it('sets the refresh basis of the entry naming the id, keeping its quotes', { meta: { steps: 0 } }, () => {
    // Arrange
    const source = `describe('f', { meta: { justifies: [{ id: "${id}", basis: 'refresh', reason: 'Kept.' }] } }, () => {})`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.ts', id, basis: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })

    // Assert
    expect(refreshed).toBe(source.replace('refresh', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'))
  })

  it('sets a JSON-quoted basis key', { meta: { steps: 0 } }, () => {
    // Arrange
    const source = `f({ meta: { justifies: [${JSON.stringify({ id, basis: 'refresh', reason: 'Kept.' })}] } })`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.ts', id, basis: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })

    // Assert
    expect(refreshed).toBe(source.replace('refresh', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'))
  })

  it('leaves an entry naming another id as it was', { meta: { steps: 0 } }, () => {
    // Arrange
    const other = JSON.stringify({ id: 'call|src/a.ts|g|0|g', basis: 'refresh', reason: 'Other.' })
    const mine = JSON.stringify({ id, basis: 'refresh', reason: 'Kept.' })
    const source = `f({ meta: { justifies: [${other}, ${mine}] } })`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.ts', id, basis: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })

    // Assert
    expect(refreshed).toBe(`f({ meta: { justifies: [${other}, ${mine.replace('refresh', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')}] } })`)
  })

  it('sets the basis of an entry whose id holds braces', { meta: { steps: 0 } }, () => {
    // Arrange
    const braced = 'tell|src/a.ts|f|0|{}'
    const source = `f({ meta: { justifies: [${JSON.stringify({ id: braced, basis: 'refresh', reason: 'Kept.' })}] } })`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.ts', id: braced, basis: 'a'.repeat(64) })

    // Assert
    expect(refreshed).toBe(source.replace('refresh', 'a'.repeat(64)))
  })

  it('sets the basis property, never basis text inside the reason', { meta: { steps: 0 } }, () => {
    // Arrange
    const source = `f({ meta: { justifies: [{ id: "${id}", reason: "kept since basis: 'refresh' reads oddly", basis: 'refresh' }] } })`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.ts', id, basis: 'a'.repeat(64) })

    // Assert
    expect(refreshed).toBe(`f({ meta: { justifies: [{ id: "${id}", reason: "kept since basis: 'refresh' reads oddly", basis: '${'a'.repeat(64)}' }] } })`)
  })

  it('sets the justification, never a fixture shaped like one before it', { meta: { steps: 0 } }, () => {
    // Arrange
    const entry = JSON.stringify({ id, basis: 'refresh', reason: 'Kept.' })
    const source = `const fixture = { meta: { justifies: [${entry}] } }\ndescribe('f', { meta: { justifies: [${entry}] } }, () => {})`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.ts', id, basis: 'a'.repeat(64) })

    // Assert
    expect(refreshed).toBe(`const fixture = { meta: { justifies: [${entry}] } }\ndescribe('f', { meta: { justifies: [${entry.replace('refresh', 'a'.repeat(64))}] } }, () => {})`)
  })

  it('reads a TSX test file holding JSX', { meta: { steps: 0 } }, () => {
    // Arrange
    const source = `const view = <div />\ndescribe('f', { meta: { justifies: [{ id: "${id}", basis: 'refresh', reason: 'Kept.' }] } }, () => {})`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.tsx', id, basis: 'a'.repeat(64) })

    // Assert
    expect(refreshed).toBe(source.replace('refresh', 'a'.repeat(64)))
  })

  it('answers null when two entries name the id', { meta: { steps: 0 } }, () => {
    // Arrange
    const entry = JSON.stringify({ id, basis: 'refresh', reason: 'Kept.' })
    const source = `describe('f', { meta: { justifies: [${entry}] } }, () => {})\ndescribe('g', { meta: { justifies: [${entry}] } }, () => {})`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.ts', id, basis: 'a'.repeat(64) })

    // Assert
    expect(refreshed).toBeNull()
  })

  it('answers null when the entry naming the id holds a hash rather than refresh', { meta: { steps: 0 } }, () => {
    // Arrange
    const source = `f({ meta: { justifies: [${JSON.stringify({ id, basis: '0'.repeat(64), reason: 'Kept.' })}] } })`

    // Act
    const refreshed = refreshedSourceOf({ source, path: 'a.test.ts', id, basis: 'a'.repeat(64) })

    // Assert
    expect(refreshed).toBeNull()
  })

  it('answers null when no entry names the id', { meta: { steps: 0 } }, () => {
    // Act
    const refreshed = refreshedSourceOf({ source: 'f({ meta: { justifies: [] } })', path: 'a.test.ts', id, basis: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })

    // Assert
    expect(refreshed).toBeNull()
  })
})
