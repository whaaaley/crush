import { describe, expect, it } from 'vite-plus/test'
import { hintLinesOf } from './hints.ts'

const lastOf = (lines: string[]): string => lines.at(-1) ?? ''

describe('hintLinesOf', () => {
  it('ends every command in every state with a next line naming a vp command', { meta: { steps: 0 } }, () => {
    // Arrange
    const inputs = (['record', 'judge', 'questions', 'explore'] as const).flatMap((command) => [true, false].flatMap((isPassed) => [0, 2].map((open) => ({ command, isPassed, isRelated: false, open }))))

    // Act
    const lasts = inputs.map((input) => lastOf(hintLinesOf(input)))

    // Assert
    expect(lasts.filter((line) => !line.startsWith('next: ') || !line.includes('`vp '))).toEqual([])
  })

  it('ends a passed record with the judge step', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'record', isPassed: true, isRelated: false, open: 0 })

    // Assert
    expect(lastOf(lines)).toBe('next: step 2 of 3, judge: run `vp run judge`')
  })

  it('ends a failed record with recording again', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'record', isPassed: false, isRelated: false, open: 0 })

    // Assert
    expect(lastOf(lines)).toBe('next: step 1 of 3, record: make each failing test printed above these lines pass, then run `vp run record` again')
  })

  it('names the related command after a related run', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'record', isPassed: true, isRelated: true, open: 0 })

    // Assert
    expect(lastOf(lines)).toBe('next: step 2 of 3, judge: run `vp run judge:related <paths>`')
  })

  it('ends a passed judge with the questions step', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'judge', isPassed: true, isRelated: false, open: 0 })

    // Assert
    expect(lastOf(lines)).toBe('next: step 3 of 3, questions: run `vp run questions` and answer each question from the top')
  })

  it('ends a failed judge with judging again', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'judge', isPassed: false, isRelated: false, open: 0 })

    // Assert
    expect(lastOf(lines)).toBe('next: step 2 of 3, judge: fix each failure printed above these lines, then run `vp run judge` again')
  })

  it('ends explore with reading its findings as questions', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'explore', isPassed: true, isRelated: false, open: 0 })

    // Assert
    expect(lastOf(lines)).toBe("next: step 3 of 3, questions: run `vp run questions` to read explore's findings with the other questions")
  })

  it('ends questions with answering while any is open', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: false, isRelated: false, open: 2 })

    // Assert
    expect(lastOf(lines)).toBe(
      'next: step 3 of 3, questions: answer the 2 open questions from the top as their printed answers say, then run `vp run record:related <paths>`, `vp run judge:related <paths>` and `vp run questions` until it shows 0 open',
    )
  })

  it('ends questions with the redundant judge once none is open', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: true, isRelated: false, open: 0 })

    // Assert
    expect(lastOf(lines)).toBe('next: done: 0 questions are open; run `vp run judge:redundant` to find tests another test already catches')
  })

  it('ends a failed questions run with no question open with fixing its failures, never done', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: false, isRelated: false, open: 0 })

    // Assert
    expect(lastOf(lines)).toBe('next: step 3 of 3, questions: fix each failure printed above these lines, then run `vp run questions` again')
  })

  it("puts the command's hint and the skill line before the steps", { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'judge', isPassed: true, isRelated: false, open: 0 })

    // Assert
    expect(lines.slice(0, 3)).toEqual([
      '',
      'hint: questions lists each open question with its printed answers, and one answer near the top can settle questions farther down',
      "skill: load the crush skill, or read the SKILL.md in crush's checkout, before acting on this output",
    ])
  })
})
