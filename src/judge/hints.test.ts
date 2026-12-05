import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { describe, expect, it } from 'vite-plus/test'
import { hintLinesOf, plainPathPattern } from './hints.ts'

// Matches the consumer setup's fenced JSON block of package scripts, capturing the object.
const scriptsBlockPattern = /```json\n(\{\n\s+"record"[\s\S]*?\})\n```/

// Matches each `vp run <task>` a line names, capturing the task.
const namedTaskPattern = /`vp run ([\w:]+)/g

const lastOf = (lines: string[]): string => lines.at(-1) ?? ''

describe('hintLinesOf', () => {
  it('ends every command in every state with a next line naming a vp command', { meta: { steps: 0 } }, () => {
    // Arrange
    const inputs = (['record', 'judge', 'questions', 'explore'] as const).flatMap((command) => [true, false].flatMap((isPassed) => [0, 2].map((open) => ({ command, isPassed, related: [], open, firstFile: open ? 'src/a.ts' : null }))))

    // Act
    const lasts = inputs.map((input) => lastOf(hintLinesOf(input)))

    // Assert
    expect(lasts.filter((line) => !line.startsWith('next: ') || !line.includes('`vp '))).toEqual([])
  })

  it('ends a passed record with the judge step', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'record', isPassed: true, related: [], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe('next: step 2 of 3, judge: run `vp run judge`')
  })

  it('ends a failed record with recording again', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'record', isPassed: false, related: [], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe('next: step 1 of 3, record: make each failing test printed above these lines pass, then run `vp run record` again')
  })

  it('names the related command and its paths after a related run', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'record', isPassed: true, related: ['src/a.ts'], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe('next: step 2 of 3, judge: run `vp run judge:related src/a.ts`')
  })

  it('ends a passed judge with the questions step', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'judge', isPassed: true, related: [], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe('next: step 3 of 3, questions: run `vp run questions` and answer each question from the top')
  })

  it('ends a failed judge with judging again', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'judge', isPassed: false, related: [], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe('next: step 2 of 3, judge: fix each failure printed above these lines, then run `vp run judge` again')
  })

  it('ends explore with reading its findings as questions', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'explore', isPassed: true, related: [], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe("next: step 3 of 3, questions: run `vp run questions` to read explore's findings with the other questions")
  })

  it('ends questions with answering the first open question in its file while any is open', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: false, related: [], open: 2, firstFile: 'src/a.ts' })

    // Assert
    expect(lastOf(lines)).toBe(
      'next: step 3 of 3, questions: answer the first of the 2 open questions, in src/a.ts, as its printed answers say, then run `vp run record:related src/a.ts`, `vp run judge:related src/a.ts` and `vp run questions`',
    )
  })

  it('ends questions with the full commands while only questions naming no file are open', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: false, related: [], open: 2, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe('next: step 3 of 3, questions: answer the 2 open questions from the top as their printed answers say, then run `vp run record`, `vp run judge` and `vp run questions`')
  })

  it('ends questions with the redundant judge once none is open', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: true, related: [], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe('next: done: 0 questions are open; run `vp run judge:redundant` to find tests another test already catches')
  })

  it('ends a failed questions run with no question open with fixing its failures, never done', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: false, related: [], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe('next: step 3 of 3, questions: fix each failure printed above these lines, then run `vp run questions` again')
  })

  it('names asking the user in the questions hint', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: false, related: [], open: 2, firstFile: 'src/a.ts' })

    // Assert
    expect(lines).toContain(
      "hint: answer with a test for behavior that must stay, with simpler code for behavior that can go, and with a justification only when no input can answer; ask the user, with the question's id and both readings, when the code's intent is unknown",
    )
  })

  it('tells the agent not to stop at a question that needs the user while any is open', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: false, related: [], open: 2, firstFile: 'src/a.ts' })

    // Assert
    expect(lines).toContain("don't: stop at a question that needs the user's intent; note it for the user and take the next")
  })

  it('names only tasks the consumer setup defines in every next line', { meta: { steps: 0 } }, () => {
    // Arrange
    const setup = readFileSync(join(import.meta.dirname, '../../references/consumer-setup.md'), 'utf8')
    const [, scripts = '{}'] = scriptsBlockPattern.exec(setup) ?? []
    const tasks = new Set(Object.keys(z.record(z.string(), z.string()).parse(JSON.parse(scripts))))
    const scopes: string[][] = [[], ['src/a.ts']]
    const inputs = (['record', 'judge', 'questions', 'explore'] as const).flatMap((command) => scopes.flatMap((related) => [0, 2].map((open) => ({ command, isPassed: !open, related, open, firstFile: open ? 'src/a.ts' : null }))))

    // Act
    const named = inputs.flatMap((input) => [...lastOf(hintLinesOf(input)).matchAll(namedTaskPattern)].map(([, task]) => task))

    // Assert
    expect(named.filter((task) => !task || !tasks.has(task))).toEqual([])
  })

  it('quotes a related path the shell would split', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'record', isPassed: true, related: ["src/it's a.ts"], open: 0, firstFile: null })

    // Assert
    expect(lastOf(lines)).toBe("next: step 2 of 3, judge: run `vp run judge:related 'src/it'\\''s a.ts'`")
  })

  it('quotes the first open file the shell would split', { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'questions', isPassed: false, related: [], open: 1, firstFile: 'src/my file.ts' })

    // Assert
    expect(lastOf(lines)).toContain("`vp run record:related 'src/my file.ts'`")
  })

  it("puts the command's hint and the skill line before the steps", { meta: { steps: 0 } }, () => {
    // Act
    const lines = hintLinesOf({ command: 'judge', isPassed: true, related: [], open: 0, firstFile: null })

    // Assert
    expect(lines.slice(0, 3)).toEqual([
      '',
      'hint: questions lists each open question with its printed answers, and one answer near the top can settle questions farther down',
      "skill: load the crush skill, or read the SKILL.md in crush's checkout, before acting on this output",
    ])
  })
})

describe('plainPathPattern', () => {
  it('matches a path of word characters, dots, slashes and dashes', () => {
    expect(plainPathPattern.test('src/a-b/c.test.ts')).toBe(true)
  })

  it('refuses a path with a space', () => {
    expect(plainPathPattern.test('src/my file.ts')).toBe(false)
  })
})
