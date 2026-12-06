import { describe, expect, it } from 'vite-plus/test'
import { changedDuringRunOf, failedJudgingOf, markedPluginOf, missingVitestOf, refusedJudge, stalePluginOf, stalePlanOf, stillWorkingOf, unreadableRecordOf } from './refusals.ts'

describe('refusals', () => {
  it('names a vp command in every refusal', { meta: { steps: 0 } }, () => {
    // Arrange
    const texts = [
      unreadableRecordOf({ path: 'p', message: 'm' }),
      stillWorkingOf(['a.test.ts'], 1),
      refusedJudge,
      stalePlanOf(['a.ts']),
      changedDuringRunOf(['a.ts']),
      failedJudgingOf(1),
      missingVitestOf('/p'),
      stalePluginOf('fuzz', 'src/a.ts'),
      markedPluginOf('fuzz', 1),
    ]

    // Assert
    expect(texts.filter((text) => !text.includes('`vp '))).toEqual([])
  })

  it('names a rebuild for an unreadable record', { meta: { steps: 0 } }, () => {
    // Act
    const text = unreadableRecordOf({ path: '.crush/record.db', message: 'file is not a database' })

    // Assert
    expect(text).toBe('the record at .crush/record.db could not be read: file is not a database; delete it and run `vp run record` to rebuild it')
  })

  it('names a record for files still marked working', { meta: { steps: 0 } }, () => {
    // Act
    const text = stillWorkingOf(['a.test.ts'], 100)

    // Assert
    expect(text).toBe('test files still working after 100 ms: a.test.ts; let the run holding them finish, or run `vp run record` if it stopped')
  })

  it('names a judge for a refused judge phase', { meta: { steps: 0 } }, () => {
    // Assert
    expect(refusedJudge).toBe('the judge phase was refused, so this run has no parts to report; run `vp run judge` again')
  })

  it('names a judge for a stale plan', { meta: { steps: 0 } }, () => {
    // Act
    const text = stalePlanOf(['src/a.ts', 'src/b.ts'])

    // Assert
    expect(text).toBe("crush's plan is stale for src/a.ts, src/b.ts; run `vp run judge` again")
  })

  it('names a judge for sources changed during the run', { meta: { steps: 0 } }, () => {
    // Act
    const text = changedDuringRunOf(['src/a.ts'])

    // Assert
    expect(text).toBe("crush's plan is stale, since these sources changed during the run: src/a.ts. Their sites stay unjudged until `vp run judge` runs again.")
  })

  it('names a judge for test files that failed judging', { meta: { steps: 0 } }, () => {
    // Act
    const text = failedJudgingOf(2)

    // Assert
    expect(text).toBe('2 test files failed during judging; make them pass, then run `vp run judge` again')
  })

  it('names the install for a missing vite-plus', { meta: { steps: 0 } }, () => {
    // Act
    const text = missingVitestOf('/project')

    // Assert
    expect(text).toBe('crush found no vite-plus/test from /project; install it with `vp add -D vite-plus`')
  })
})
