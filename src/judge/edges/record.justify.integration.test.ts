import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assert, describe, expect, it } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { recordPathOf } from './vitest.ts'
import { recordAt, recordedOf } from './record.projects.testing.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: justifications', () => {
  it('restores a folded mutant question when the missing fork side is justified', () => {
    const id = 'side|src/sign.ts|sign|0|n > 0'
    const reason = 'Only positive numbers can enter this fixture.'
    const testsWith = (basis: string): string[] => [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      `describe('sign', { meta: { justifies: [${JSON.stringify({ id, basis, reason })}] } }, () => {`,
      "  it('signs a positive', () => expect(sign(1)).toBe('positive'))",
      '})',
    ]
    const { root, output } = recordedOf(testsWith('0'.repeat(64)))
    const mutant = 'Can any input tell `n > 0` from `(n >= 0)`'
    const dead = "Can any input run `'other'`"
    const basis = output.match(/id: side\|src\/sign\.ts\|sign\|0\|n > 0\n\s+basis: ([a-f0-9]{64})/)?.[1]
    assert(basis, output)
    expect(output).not.toContain(mutant)
    expect(output).not.toContain(dead)

    writeFileSync(join(root, 'src/sign.test.ts'), testsWith(basis).join('\n'))
    const accepted = recordAt(root, []).output

    expect(accepted).toContain(`reason: ${reason}`)
    expect(accepted).toContain(mutant)
    expect(accepted).toContain(dead)
  }, 240_000)

  it('keeps internal justification markers off public metadata and arrays', () => {
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "const signed = describe('sign', { meta: { justifies: [] } }, () => {",
      "  it('sees only declared metadata', ({ task }) => {",
      "    expect(Reflect.ownKeys(task.meta)).toEqual(['justifies'])",
      "    expect(Reflect.ownKeys(task.meta.justifies ?? [])).toEqual(['length'])",
      '    expect(saved).toBe(task.suite?.meta.justifies)',
      '    expect(structuredClone(saved)).toEqual([])',
      '  })',
      '})',
      'const saved = signed.suite?.meta.justifies',
    ]
    const { root } = recordedOf(lines)
    const runs = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(runs.flatMap(({ tests }) => tests.map(({ passed }) => passed))).toEqual([true])
  }, 120_000)

  it('marks a justification without reading unrelated metadata getters', () => {
    const lines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      'let limit = 1',
      "describe('sign', { meta: { justifies: [], get limit() { return limit } } }, () => {",
      "  it('reads the live limit', ({ task }) => expect(Reflect.get(task.suite?.meta ?? {}, 'limit')).toBe(2))",
      '})',
      'limit = 2',
    ]
    const { root } = recordedOf(lines)
    const runs = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
    expect(runs.flatMap(({ tests }) => tests.map(({ passed }) => passed))).toEqual([true])
  }, 120_000)

  it('reports a stale justification apart from new questions', () => {
    // Arrange
    const entry = JSON.stringify({ id: 'call|src/sign.ts|sign|0|sign', basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('sign', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`]

    // Act
    const { output } = recordedOf(lines)

    // Assert
    expect(output).toContain('justified as "Kept.", but its basis changed since: answer it, or set its basis to refresh once the reason still holds')
  }, 240_000)

  it('writes the current basis in place of a refresh basis and accepts the entry', () => {
    // Arrange
    const reason = 'Kept.'
    const entry = JSON.stringify({ id: 'call|src/sign.ts|sign|0|sign', basis: 'refresh', reason })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('sign', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`]
    const { root } = recordedOf(lines)

    // Act
    const after = recordAt(root, []).output

    // Assert
    const written = readFileSync(join(root, 'src/sign.test.ts'), 'utf8')
    expect({ isRefreshed: !written.includes('"refresh"'), isAccepted: after.includes(`reason: ${reason}`) }).toEqual({ isRefreshed: true, isAccepted: true })
  }, 240_000)

  it('collects a parent justification once when child suites inherit it', () => {
    const id = 'crush|src/sign.ts|sign|0|gone'
    const entry = JSON.stringify({ id, basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('sign', { meta: { justifies: [${entry}] } }, () => {`, "  describe('child', () => it('runs', () => {}))", '})']
    const { output } = recordedOf(lines)
    expect(output).toContain(`a justification of ${id} names no question crush asks`)
  }, 120_000)

  it('refuses an indirect child override of a literal parent justification', () => {
    const entry = JSON.stringify({ id: 'crush|src/sign.ts|sign|0|gone', basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = [
      "import { describe, it } from 'vite-plus/test'",
      `const entries = [${entry}]`,
      `describe('sign', { meta: { justifies: [${entry}] } }, () => {`,
      "  describe('child', { meta: { justifies: entries } }, () => it('runs', () => {}))",
      '})',
    ]
    const { output } = recordedOf(lines)
    expect(output).toContain('src/sign.test.ts::sign > child must declare meta.justifies as an inline literal array')
  }, 120_000)

  it('refuses a justification array supplied through a local constant', () => {
    const entry = JSON.stringify({ id: 'call|src/sign.ts|sign|0|sign', basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `const entries = [${entry}]`, "describe('sign', { meta: { justifies: entries } }, () => it('runs', () => {}))"]
    const { output } = recordedOf(lines)
    expect(output).toContain('src/sign.test.ts::sign must declare meta.justifies as an inline literal array')
  }, 120_000)

  it('takes justifications from nested describes and keeps them through unrelated test edits', () => {
    const placeholder = '0'.repeat(64)
    const testLines = [
      "import { describe, expect, it } from 'vite-plus/test'",
      "import { f } from './sign.ts'",
      "describe('outer', () => {",
      "  describe('f', { meta: { justifies: [ENTRY] } }, () => {",
      "    it('gets zero', () => { expect(f(true, 0)).toBe(0) })",
      '  })',
      '})',
    ]
    const sourceLines = ['export const f = (take: boolean, n: number): number => {', '  if (take) return n * 2', '  return 1', '}', '']
    const { root, output: initial } = recordedOf(
      testLines.map((line) => line.replace('ENTRY', '')),
      sourceLines,
    )
    // Matches the question and basis for changing the arithmetic operator.
    const questionPattern = /id: (tell\|src\/sign\.ts\|f\|\d+\|n \* 2)\n\s+basis: ([a-f0-9]{64})/
    const [, id, initialBasis] = initial.match(questionPattern) ?? []
    assert(id && initialBasis, initial)
    const reason = 'The arithmetic is kept by design.'
    const testFile = join(root, 'src/sign.test.ts')
    const writeEntry = (basis: string, writtenReason = reason): void => writeFileSync(testFile, testLines.join('\n').replace('ENTRY', JSON.stringify({ id, basis, reason: writtenReason })))
    writeEntry(placeholder)
    const unrelated = join(root, 'src/unrelated.test.ts')
    writeFileSync(unrelated, "import { expect, it } from 'vite-plus/test'\nimport { f } from './sign.ts'\nit('loads f', () => expect(typeof f).toBe('function'))\n")
    const stale = recordAt(root, []).output
    expect(stale).toContain(`justified as "${reason}", but its basis changed since`)
    // Matches the basis printed under this entry's own id, since another tell question shares its code.
    const basis = stale.match(new RegExp(`id: ${id.replaceAll(/[|*]/g, '\\$&')}\\n\\s+basis: ([a-f0-9]{64})`))?.[1]
    assert(basis, stale)
    const verdictBases = (): string[][] => {
      return readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false }))
        .filter(({ file }) => file === 'src/sign.test.ts')
        .flatMap(({ verdicts }) => verdicts.map(({ key, basis }) => [key, basis]))
    }
    const originalVerdictBases = verdictBases()
    expect(originalVerdictBases.length).toBeGreaterThan(0)
    const rewrittenReason = 'A longer explanation for keeping the arithmetic.'
    writeEntry('1'.repeat(64), rewrittenReason)
    const rewritten = recordAt(root, []).output
    expect(rewritten).toContain(`justified as "${rewrittenReason}", but its basis changed since`)
    // Matches every question id paired with the basis printed immediately after it.
    const basesOf = (output: string): string[][] => [...output.matchAll(/id: ([^\n]+)\n\s+basis: ([a-f0-9]{64})/g)].map(([, id, digest]) => [String(id), String(digest)])
    expect(basesOf(rewritten)).toEqual(basesOf(stale))
    expect(verdictBases()).toEqual(originalVerdictBases)
    const repeated = recordAt(root, []).output
    expect(basesOf(repeated)).toEqual(basesOf(rewritten))
    expect(verdictBases()).toEqual(originalVerdictBases)
    writeEntry(basis)
    const accepted = recordAt(root, []).output
    expect(accepted).toContain(`reason: ${reason}`)
    writeFileSync(unrelated, "import { expect, it } from 'vite-plus/test'\nimport { f } from './sign.ts'\nit('only loads f', () => expect(typeof f).toBe('function'))\n")
    const afterEdit = recordAt(root, []).output
    expect(afterEdit).toContain(`reason: ${reason}`)
    writeFileSync(testFile, readFileSync(testFile, 'utf8').replace('toBe(0)', 'toEqual(0)'))
    const afterWitnessEdit = recordAt(root, []).output
    expect(afterWitnessEdit).toContain(`justified as "${reason}", but its basis changed since`)
  }, 360_000)

  it('names the suite with malformed justification metadata', () => {
    const lines = ["import { describe, it } from 'vite-plus/test'", "describe('sign', { meta: { justifies: [{ id: 'wrong', basis: 'wrong', reason: ' ' }] } }, () => {", "  it('runs', () => {})", '})']
    const { output } = recordedOf(lines)
    expect(output).toContain('src/sign.test.ts::sign meta.justifies must list')
  }, 120_000)

  it('names both describes that justify one question', () => {
    const entry = JSON.stringify({ id: 'reach|src/sign.ts|sign|0|x', basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('first', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`, `describe('second', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`]
    const { output } = recordedOf(lines)
    expect(output).toContain('src/sign.test.ts::first and src/sign.test.ts::second both justify')
  }, 120_000)

  it('asks to remove a suite justification whose question is gone', () => {
    const id = 'crush|src/sign.ts|sign|0|gone'
    const entry = JSON.stringify({ id, basis: '0'.repeat(64), reason: 'Kept.' })
    const lines = ["import { describe, it } from 'vite-plus/test'", `describe('sign', { meta: { justifies: [${entry}] } }, () => it('runs', () => {}))`]
    const { output } = recordedOf(lines)
    expect(output).toContain(`a justification of ${id} names no question crush asks`)
  }, 120_000)
})
