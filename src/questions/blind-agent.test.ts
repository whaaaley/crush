import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { describe, expect, it } from 'vite-plus/test'
import { hintLinesOf } from '../judge/hints.ts'
import { questionsOf } from './questions.operations.ts'
import { questionKinds } from './questions.schema.ts'

// Each case is text crush prints, the action a blind agent took from that text alone with SKILL.md, and whether it was the expected one.
// A changed wording fails here until a blind agent reads the new text again and its answer is saved in the cases file.
const caseInput = z.object({
  kind: z.string(),
  input: z.record(z.string(), z.unknown()).optional(),
  text: z.string(),
  expected: z.string(),
  agent: z.string(),
  matches: z.boolean(),
})

const cases = z.array(caseInput).parse(JSON.parse(readFileSync(join(import.meta.dirname, 'blind-agent.cases.json'), 'utf8')))

const commandInput = z.object({ command: z.enum(['record', 'judge', 'questions', 'explore']), isPassed: z.boolean(), related: z.array(z.string()), open: z.number(), firstFile: z.string().nullable() })

const wordedKind = z.enum(questionKinds).exclude(['steps', 'answers'])

const questionCaseInput = z.object({ function: z.string(), code: z.string(), replacement: z.string() })

// The answers kind is in the id pattern, but crush builds no question of it, so no case can show its text.
const unbuiltKinds: ReadonlySet<string> = new Set(['answers'])

describe('blind-agent cases', () => {
  it('holds a case for every question kind crush builds', { meta: { steps: 0 } }, () => {
    // Act
    const kinds = new Set(cases.map(({ kind }) => kind))

    // Assert
    expect(questionKinds.filter((kind) => !unbuiltKinds.has(kind) && !kinds.has(kind))).toEqual([])
  })

  it('prints each question case as its saved text', { meta: { steps: 0 } }, () => {
    // Arrange
    const worded = cases.filter(({ kind, input }) => input && !kind.startsWith('command: '))

    // Act
    const texts = worded.map(({ kind, input }) => {
      const [question] = questionsOf([{ kind: wordedKind.parse(kind), file: 'src/a.ts', ...questionCaseInput.parse(input) }])
      return question ? [question.ask, ...question.answers].join('\n') : ''
    })

    // Assert
    expect(texts).toEqual(worded.map(({ text }) => text))
  })

  it('ends each command case with its saved lines', { meta: { steps: 0 } }, () => {
    // Arrange
    const commands = cases.filter(({ kind }) => kind.startsWith('command: '))

    // Act
    const texts = commands.map(({ input }) => hintLinesOf(commandInput.parse(input)).join('\n').trim())

    // Assert
    expect(texts).toEqual(commands.map(({ text }) => text))
  })

  it('shows the blind agent taking the expected action in every case', { meta: { steps: 0 } }, () => {
    // Assert
    expect(cases.filter(({ matches }) => !matches).map(({ kind }) => kind)).toEqual([])
  })
})
