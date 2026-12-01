import { describe, expect, it } from 'vite-plus/test'
import { encodedQuestionIdLength } from '../questions/questions.schema.ts'
import { candidateInput, holdInput, judgedInput, stepsSettingInput, verifiedInput } from './judge.schema.ts'

describe('stepsSettingInput', () => {
  it('reads the steps setting the report is handed as on or off', { meta: { steps: 0 } }, () => {
    expect([stepsSettingInput.parse(true), stepsSettingInput.parse(false)]).toEqual([true, false])
  })

  it('refuses a steps setting handed as text', { meta: { steps: 0 } }, () => {
    expect(stepsSettingInput.safeParse('true').success).toBe(false)
  })
})

describe('judge record input bounds', () => {
  it('requires a nonempty candidate key and an edit', { meta: { steps: 0 } }, () => {
    const candidate = { point: 0, forced: false, start: 0 }
    const key = 'k'.repeat(1_048_576)
    const edits = [{ start: 0, end: 1 }]
    expect(
      [
        { key, edits },
        { key: key + 'k', edits },
        { key: '', edits },
        { key, edits: [] },
      ].map((value) => candidateInput.safeParse({ ...candidate, ...value }).success),
    ).toEqual([true, false, false, false])
  })

  it('bounds held keys, basis hashes, and witness keys', { meta: { steps: 0 } }, () => {
    const key = 'k'.repeat(1_048_576)
    const basis = 'h'.repeat(128)
    const test = 't'.repeat(4096)
    const hold = { key, basis, tests: [test] }
    expect([hold, { ...hold, key: key + 'k' }, { ...hold, basis: basis + 'h' }, { ...hold, basis: '' }, { ...hold, tests: [test + 't'] }].map((value) => holdInput.safeParse(value).success)).toEqual([true, false, false, false, false])
  })

  it('requires named test occurrences to start at one', { meta: { steps: 0 } }, () => {
    const test = {
      key: 'test',
      passed: true,
      failure: null,
      steps: 0,
      ticks: 0,
      ns: 0,
      answers: [],
      keeps: null,
      statedSteps: null,
      stepsReason: null,
      isSteady: true,
    }
    const name = { groups: [], title: 'test' }
    expect([0, 1].map((occurrence) => judgedInput.shape.tests.element.safeParse({ ...test, name: { ...name, occurrence } }).success)).toEqual([false, true])
  })

  it('bounds the candidate basis and dropped keys in a joint check', { meta: { steps: 0 } }, () => {
    const candidates = 'h'.repeat(128)
    const key = 'k'.repeat(1_048_576)
    const check = { file: 'a.test.ts', candidates, dropped: [{ key, tests: [] }] }
    expect([check, { ...check, candidates: candidates + 'h' }, { ...check, dropped: [{ key: key + 'k', tests: [] }] }].map((value) => verifiedInput.safeParse(value).success)).toEqual([true, false, false])
  })

  it('accepts judged text at its maximum and rejects the next character', { meta: { steps: 0 } }, () => {
    const { failure, answers, keeps, stepsReason } = judgedInput.shape.tests.element.shape
    const bounds = [
      { schema: failure, max: 65_536 },
      { schema: answers.element, max: encodedQuestionIdLength },
      { schema: keeps, max: 4096 },
      { schema: stepsReason, max: 4096 },
      { schema: judgedInput.shape.verdicts.element.shape.basis, max: 128 },
      { schema: judgedInput.shape.reads.element.shape.hash, max: 128 },
      { schema: judgedInput.shape.hash, max: 128 },
    ]
    for (const { schema, max } of bounds) {
      expect(schema.safeParse('x'.repeat(max)).success).toBe(true)
      expect(schema.safeParse('x'.repeat(max + 1)).success).toBe(false)
    }
  })
})
