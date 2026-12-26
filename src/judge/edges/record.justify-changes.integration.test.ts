import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, describe, expect, it } from 'vite-plus/test'
import { getCandidates } from '../../record/edges/merge.db.ts'
import { getJudged } from '../../record/edges/parts.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { recordPathOf } from './vitest.ts'
import { recordAt, recordedOf, type Verdict } from './record.projects.testing.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: changed justifications', () => {
  it('reopens a justification moved across files whose diagnostic titles collide', () => {
    const id = 'call|src/sign.ts|sign|0|sign'
    const reason = 'Kept.'
    const fileOf = (title: string, entry: string): string => `import { describe, it } from 'vite-plus/test'\ndescribe(${JSON.stringify(title)}, { meta: { justifies: [${entry}] } }, () => it(${JSON.stringify(title)}, () => {}))`
    const entryOf = (basis: string): string => JSON.stringify({ id, basis, reason })
    const { root } = recordedOf(["import { it } from 'vite-plus/test'", "it('runs', () => {})"])
    const first = join(root, 'src/a.test.ts')
    const second = join(root, 'src/a.test.ts::b.test.ts')
    writeFileSync(first, fileOf('b.test.ts::f', entryOf('0'.repeat(64))))
    writeFileSync(second, fileOf('f', ''))
    const seeded = recordAt(root, []).output
    // Matches the basis printed for the call question.
    const basis = seeded.match(/id: call\|src\/sign\.ts\|sign\|0\|sign\n\s+basis: ([a-f0-9]{64})/)?.[1]
    assert(basis, seeded)
    const entry = entryOf(basis)
    writeFileSync(first, fileOf('b.test.ts::f', entry))
    expect(recordAt(root, []).output).toContain(`reason: ${reason}`)
    writeFileSync(first, fileOf('b.test.ts::f', ''))
    writeFileSync(second, fileOf('f', entry))
    expect(recordAt(root, []).output).toContain(`justified as "${reason}", but its basis changed since`)
  }, 240_000)

  it('reopens an accepted justification moved between existing arrays', () => {
    const id = 'call|src/sign.ts|sign|0|sign'
    const reason = 'Kept.'
    const linesOf = (first: string, second: string): string[] => [
      "import { describe, it } from 'vite-plus/test'",
      `describe('sign', { meta: { justifies: [${first}] } }, () => it('runs', () => {}))`,
      `describe('other', { meta: { justifies: [${second}] } }, () => it('runs', () => {}))`,
    ]
    const entryOf = (basis: string): string => JSON.stringify({ id, basis, reason })
    const { root, output } = recordedOf(linesOf(entryOf('0'.repeat(64)), ''))
    // Matches the basis printed for the call question.
    const basis = output.match(/id: call\|src\/sign\.ts\|sign\|0\|sign\n\s+basis: ([a-f0-9]{64})/)?.[1]
    assert(basis, output)
    const testFile = join(root, 'src/sign.test.ts')
    const entry = entryOf(basis)
    writeFileSync(testFile, linesOf(entry, '').join('\n'))
    const accepted = recordAt(root, []).output
    expect(accepted).toContain(`reason: ${reason}`)
    writeFileSync(testFile, linesOf('', entry).join('\n'))
    const moved = recordAt(root, []).output
    expect(moved).toContain(`justified as "${reason}", but its basis changed since`)
    const otherEntry = JSON.stringify({ id: 'call|src/sign.ts|other|0|other', basis: '0'.repeat(64), reason: 'Other.' })
    writeFileSync(testFile, linesOf(`${otherEntry},${entry}`, '').join('\n'))
    const shifted = recordAt(root, []).output
    expect(shifted).toContain(`justified as "${reason}", but its basis changed since`)
  }, 240_000)

  it('rejudges when a literal justification moves to a different suite', () => {
    const entry = JSON.stringify({ id: 'tell|src/sign.ts|rate|0|n > 10', basis: '0'.repeat(64), reason: '1' })
    const linesOf = (first: string, second: string): string[] => [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './sign.ts'",
      `describe('rate', ${first}() => {`,
      "  it('checks the limit', ({ task }) => expect(rate(10)).toBeLessThanOrEqual(Number(task.suite?.meta.justifies?.[0]?.reason ?? 2)))",
      '})',
      `describe('rate', ${second}() => it('runs', () => {}))`,
    ]
    const options = `{ meta: { justifies: [${entry}] } }, `
    const { root } = recordedOf(linesOf(options, ''), ['export const rate = (n: number): number => (n > 10 ? 2 : 1)'])
    const boundaryOf = (): Verdict | undefined => {
      return readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
        .flatMap(({ verdicts }) => verdicts)
        .find(({ key }) => key === JSON.stringify(['EqualityOperator', 'src/sign.ts', 'rate', 'n > 10', 'n >= 10', 0]))
    }
    const before = boundaryOf()
    writeFileSync(join(root, 'src/sign.test.ts'), linesOf('', options).join('\n'))
    recordAt(root, [])
    const after = boundaryOf()
    expect([before?.status, after?.status, after?.isReused]).toEqual(['caught', 'survived', false])
  }, 240_000)

  it('checks held crushes again when a witness reads a changed reason', () => {
    const entry = JSON.stringify({ id: 'tell|src/sign.ts|left|0|on', basis: '0'.repeat(64), reason: '0' })
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { sum } from './sign.ts'",
      `describe('sum', { meta: { justifies: [${entry}] } }, () => {`,
      "  it('meets the limit', ({ task }) => expect(sum).toBeGreaterThan(Number(task.suite?.meta.justifies?.[0]?.reason)))",
      '})',
    ]
    const source = ['const left = (on: boolean) => on ? 1 : 0', 'const right = (on: boolean) => on ? 1 : 0', 'export const sum = left(true) + right(true)']
    const { root } = recordedOf(lines, source)
    const candidatesOf = (): number => readCurrentOf(recordPathOf(root), getCandidates).length
    const before = candidatesOf()
    writeFileSync(join(root, 'src/sign.test.ts'), lines.join('\n').replace('"reason":"0"', '"reason":"-1"'))
    recordAt(root, [])
    expect([before, candidatesOf()]).toEqual([2, 2])
  }, 240_000)

  it('reuses on an unchanged record the verdicts of tests that never read their suite justification', () => {
    const entry = JSON.stringify({ id: 'tell|src/sign.ts|rate|0|n > 10', basis: '0'.repeat(64), reason: '1' })
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './sign.ts'",
      `describe('rate', { meta: { justifies: [${entry}] } }, () => {`,
      "  it('checks the limit', () => expect(rate(11)).toBe(2))",
      '})',
    ]
    const { root } = recordedOf(lines, ['export const rate = (n: number): number => (n > 10 ? 2 : 1)'])
    recordAt(root, [])
    const reused = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
      .flatMap(({ verdicts }) => verdicts)
      .filter(({ status }) => status !== 'unreached')
      .map(({ isReused }) => isReused)
    expect([reused.length > 0, reused.every(Boolean)]).toEqual([true, true])
  }, 240_000)

  it('rejudges when a witness reads a changed literal justification', () => {
    const entry = JSON.stringify({ id: 'tell|src/sign.ts|rate|0|n > 10', basis: '0'.repeat(64), reason: '1' })
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { rate } from './sign.ts'",
      `describe('rate', { meta: { justifies: [${entry}] } }, () => {`,
      "  it('checks the limit', ({ task }) => expect(rate(10)).toBeLessThanOrEqual(Number(task.suite?.meta.justifies?.[0]?.reason)))",
      '})',
    ]
    const { root } = recordedOf(lines, ['export const rate = (n: number): number => (n > 10 ? 2 : 1)'])
    const boundaryOf = (): Verdict | undefined => {
      return readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
        .flatMap(({ verdicts }) => verdicts)
        .find(({ key }) => key === JSON.stringify(['EqualityOperator', 'src/sign.ts', 'rate', 'n > 10', 'n >= 10', 0]))
    }
    const before = boundaryOf()
    writeFileSync(join(root, 'src/sign.test.ts'), lines.join('\n').replace('"reason":"1"', '"reason":"2"'))
    recordAt(root, [])
    const after = boundaryOf()
    expect([before?.status, after?.status, after?.isReused]).toEqual(['caught', 'survived', false])
  }, 240_000)

  it.each([
    ['reads only how many justifications there are', '({ task }) => expect(rate(10)).toBeLessThanOrEqual(listOf(task.suite).length)'],
    ['reads a justification that is not there yet', '({ task }) => expect(rate(10)).toBeLessThanOrEqual(listOf(task.suite)[1] ? 2 : 1)'],
    ['reads a justification only while a change is forced', "({ task }) => { const given = rate(10); if (given === 2) expect(listOf(task.suite)[0].reason).toBe('2') }"],
    ['reads the reason in a list saved as the file loads', '() => expect(rate(10)).toBeLessThanOrEqual(Number(saved[0].reason))'],
    ['reads the length of a list its own code names and saves as the file loads', '() => expect(rate(10)).toBeLessThanOrEqual(named.length)', 'const named = rated.suite.meta.justifies'],
    ["reads the length of a list saved from its suite's metadata as the file loads", '() => expect(rate(10)).toBeLessThanOrEqual(held.length)', 'const held = Object.values(rated.suite.meta)[0]'],
    ['starts to read an entry added to an empty list', "() => expect(rate(10)).toBeLessThanOrEqual(Number(saved.at(-1)?.reason ?? '1'))", '', true],
    ['starts to read an added entry before a test that read the list already', "() => expect(rate(10)).toBeLessThanOrEqual(Number(saved.at(-1)?.reason ?? '1'))", "it('looks', () => expect(listOf(rated.suite)).toBeDefined())", true],
  ])('rejudges when a witness %s', { timeout: 240_000 }, (_, body, naming = '', isEmptyFirst = false) => {
    const entryOf = (code: string, reason: string): string => JSON.stringify({ id: `tell|src/sign.ts|rate|0|${code}`, basis: '0'.repeat(64), reason })
    const linesOf = (...entries: string[]): string[] => [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { listOf, rate } from './sign.ts'",
      `const rated = describe('rate', { meta: { justifies: [${entries.join(', ')}] } }, () => {`,
      `  it('checks the limit', ${body})`,
      '})',
      'const saved = listOf(rated.suite)',
      naming,
    ]
    // The helper that reaches the list sits in a file of its own, so the test file itself names nothing of it.
    const source = ['export const rate = (n: number): number => (n > 10 ? 2 : 1)', 'export const listOf = (suite: { meta: object }): { reason: string }[] => Object.values(suite.meta)[0]']
    const { root } = recordedOf(linesOf(...(isEmptyFirst ? [] : [entryOf('n > 10', '1')])), source)
    const boundaryOf = (): Verdict | undefined => {
      return readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
        .flatMap(({ verdicts }) => verdicts)
        .find(({ key }) => key === JSON.stringify(['EqualityOperator', 'src/sign.ts', 'rate', 'n > 10', 'n >= 10', 0]))
    }
    const before = boundaryOf()
    writeFileSync(join(root, 'src/sign.test.ts'), linesOf(entryOf('n > 10', '2'), entryOf('2', '2')).join('\n'))
    recordAt(root, [])
    const after = boundaryOf()
    expect([before?.status, after?.status, after?.isReused]).toEqual(['caught', 'survived', false])
  })

  it('rejudges a caught mutant when an ordinary object changes the witness input', () => {
    const lines = [
      "import { expect, it } from 'vite-plus/test'",
      "import { rate } from './sign.ts'",
      'const fixture = { meta: { justifies: 1 } }',
      "it('checks the limit', () => expect(rate(10)).toBeLessThanOrEqual(fixture.meta.justifies))",
    ]
    const { root } = recordedOf(lines, ['export const rate = (n: number): number => (n > 10 ? 2 : 1)'])
    const boundaryOf = (): Verdict | undefined => {
      const runs = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
      return runs.flatMap(({ verdicts }) => verdicts).find(({ key }) => key === JSON.stringify(['EqualityOperator', 'src/sign.ts', 'rate', 'n > 10', 'n >= 10', 0]))
    }

    const before = boundaryOf()
    writeFileSync(join(root, 'src/sign.test.ts'), lines.join('\n').replace('justifies: 1', 'justifies: 2'))
    recordAt(root, [])
    const after = boundaryOf()
    expect([before?.status, after?.status, after?.isReused]).toEqual(['caught', 'survived', false])
  }, 240_000)
})
