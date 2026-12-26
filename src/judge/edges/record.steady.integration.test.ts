import { describe, expect, it } from 'vite-plus/test'
import { getJudged } from '../../record/edges/parts.db.ts'
import { readCurrentOf } from '../../record/edges/record.testing.ts'
import { recordPathOf } from './vitest.ts'
import { recordedOf } from './record.projects.testing.ts'

// Each test runs a real record of a project in a temporary folder, which crush writes to that project's own record file, so the record cannot be in memory.

describe('command projects: steady tests', () => {
  it('never lets an unsteady test judge a site, since its work differs between runs', () => {
    // Arrange
    const tests = [
      "import { expect, it } from 'vite-plus/test'",
      "import { sign } from './sign.ts'",
      'let calls = 0',
      "it('varies', () => {",
      '  calls += 1',
      '  for (let index = 0; index < calls; index += 1) expect(sign(1)).toBeTruthy()',
      '})',
      '',
    ]

    // Act
    const { root } = recordedOf(tests)

    // Assert
    const verdicts = readCurrentOf(recordPathOf(root), (record) => getJudged(record, { withHits: false })).flatMap(({ verdicts: judged }) => judged)
    expect({ isJudged: verdicts.length > 0, judges: verdicts.filter(({ catcher, backup }) => [catcher, backup].some((key) => key?.includes('varies'))).length }).toEqual({ isJudged: true, judges: 0 })
  }, 240_000)

  it('asks a test whose two unforced reruns do different work to make it steady, never whether its count grew or fell', () => {
    // Arrange
    const sourceLines = [
      'let calls = 0',
      '',
      'export const total = (items: number[]): number => {',
      '  calls += 1',
      '  for (let pass = 0; pass < calls; pass += 1) items.at(0)',
      '  if (!items.length) return 0',
      '  let sum = 0',
      '  for (const item of items) sum += item',
      '  return sum',
      '}',
      '',
    ]
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { total } from './sign.ts'", '', "it('totals none and some', { meta: { steps: 3 } }, () => {", '  expect([total([]), total([1, 2])]).toEqual([0, 3])', '})', '']

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect([output.includes('`totals none and some` does different work on two runs with nothing forced'), output.includes('its test states 3')]).toEqual([true, false])
  }, 120_000)

  it('asks a test whose baseline does other work than its two agreeing reruns to make it steady, since the steps it states are the baseline', () => {
    // Arrange
    const sourceLines = [
      'let calls = 0',
      '',
      'export const total = (items: number[]): number => {',
      '  calls += 1',
      '  for (let pass = 0; pass < Math.min(calls, 2); pass += 1) items.at(0)',
      '  let sum = 0',
      '  for (const item of items) sum += item',
      '  return sum',
      '}',
      '',
    ]
    const testLines = ["import { expect, it } from 'vite-plus/test'", "import { total } from './sign.ts'", '', "it('totals some', { meta: { steps: 3 } }, () => {", '  expect(total([1, 2])).toEqual(3)', '})', '']

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`totals some` does different work on two runs with nothing forced')).toBe(true)
  }, 120_000)

  it('keeps a steady test steady when its suite teardown does more work on a later run, since the hooks have their own budget', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, beforeAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let isReady = false',
      'let runs = 0',
      '',
      'beforeAll(() => {',
      '  setup(4)',
      '  isReady = true',
      '})',
      '',
      'afterAll(() => {',
      '  isReady = false',
      '  runs += 1',
      '  setup(runs < 3 ? 4 : 5000)',
      '})',
      '',
      "it('requires setup', () => {",
      '  expect(isReady).toBe(true)',
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`requires setup` does different work on two runs with nothing forced')).toBe(false)
  }, 120_000)

  it('ends a rerun whose suite teardown loops forever at the hooks ceiling, reading the test as unsteady rather than hanging', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'afterAll(() => {',
      '  runs += 1',
      '  while (runs >= 3) setup(1)',
      '})',
      '',
      "it('requires teardown', { meta: { steps: 1 } }, () => {",
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output, isFinished } = recordedOf(testLines, sourceLines)

    // Assert
    expect([isFinished, output.includes('`requires teardown` does different work on two runs with nothing forced')]).toEqual([true, true])
  }, 240_000)

  it('keeps the hooks ceiling apart from the test body, so a large steady body under a large setup stays steady', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, beforeAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'beforeAll(() => {',
      '  runs += 1',
      '  setup(runs === 3 ? 1_000_000 : 4)',
      '})',
      '',
      'afterAll(() => {',
      '  expect(value()).toBe(1)',
      '})',
      '',
      "it('has a large steady body', () => {",
      '  const n = 500_000',
      '  expect(setup(n)).toBe((n * (n - 1)) / 2)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`has a large steady body` does different work on two runs with nothing forced')).toBe(false)
  }, 240_000)

  it('reads a test unsteady when its first suited rerun meets the hooks ceiling, never falling back to plain reruns that skip the teardown', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'afterAll(() => {',
      '  runs += 1',
      '  while (runs >= 2) setup(1)',
      '})',
      '',
      "it('requires teardown', { meta: { steps: 1 } }, () => {",
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`requires teardown` does different work on two runs with nothing forced')).toBe(true)
  }, 240_000)

  it('reads a test unsteady when its suited rerun meets the hooks ceiling after an earlier hook failed', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, beforeAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'beforeAll(() => {',
      "  if (runs === 1) throw new Error('setup failed first')",
      '})',
      '',
      'afterAll(() => {',
      '  runs += 1',
      '  while (runs >= 2) setup(1)',
      '})',
      '',
      "it('requires teardown', { meta: { steps: 1 } }, () => {",
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`requires teardown` does different work on two runs with nothing forced')).toBe(true)
  }, 240_000)

  it('reads a test unsteady when its second suited rerun meets the hooks ceiling, though its teardown catches the stop', () => {
    // Arrange
    const sourceLines = ['export const setup = (n: number): number => {', '  let sum = 0', '  for (let at = 0; at < n; at += 1) sum += at', '  return sum', '}', '', 'export const value = (): number => 1', '']
    const testLines = [
      "import { afterAll, expect, it } from 'vite-plus/test'",
      "import { setup, value } from './sign.ts'",
      '',
      'let runs = 0',
      '',
      'afterAll(() => {',
      '  runs += 1',
      '  try {',
      '    while (runs === 3) setup(1)',
      '  } catch {',
      '    runs += 0',
      '  }',
      '})',
      '',
      "it('requires teardown', { meta: { steps: 1 } }, () => {",
      '  expect(value()).toBe(1)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`requires teardown` does different work on two runs with nothing forced')).toBe(true)
  }, 240_000)

  it('asks the same of a test under a suite hook, measuring its reruns without the hook as its baseline is', () => {
    // Arrange
    const sourceLines = [
      'let calls = 0',
      '',
      'export const total = (items: number[]): number => {',
      '  calls += 1',
      '  for (let pass = 0; pass < Math.min(calls, 2); pass += 1) items.at(0)',
      '  let sum = 0',
      '  for (const item of items) sum += item',
      '  return sum',
      '}',
      '',
    ]
    const testLines = [
      "import { beforeAll, expect, it } from 'vite-plus/test'",
      "import { total } from './sign.ts'",
      '',
      'beforeAll(() => {})',
      '',
      "it('totals some', { meta: { steps: 3 } }, () => {",
      '  expect(total([1, 2])).toEqual(3)',
      '})',
      '',
    ]

    // Act
    const { output } = recordedOf(testLines, sourceLines)

    // Assert
    expect(output.includes('`totals some` does different work on two runs with nothing forced')).toBe(true)
  }, 120_000)
})
