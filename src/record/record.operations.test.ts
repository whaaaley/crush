import { beforeAll, describe, expect, it } from 'vite-plus/test'
import { mutationSettingsInput } from '../instrument/instrument.schema.ts'
import { basisOf, planCacheKeyOf, rulesKeyOf, unitFieldsOf, unitKeyOf } from './record.operations.ts'

describe('unitFieldsOf', () => {
  it('reads the file and function from a unit key', { meta: { steps: 0 } }, () => {
    const fields = unitFieldsOf(unitKeyOf('a.ts', ''))
    expect(fields).toEqual(['a.ts', ''])
  })

  it('rejects a unit key whose function name is not a string', { meta: { steps: 0 } }, () => {
    expect(() => unitFieldsOf('["a.ts",3]')).toThrow('"expected": "string"')
  })
})

describe('basisOf', () => {
  it('keeps an answer containing an at sign separate from the rider key and ticks', { meta: { steps: 0 } }, () => {
    const shared = { rules: 'r', isReachedUntold: false, reads: 'd' }
    const answered = basisOf({ ...shared, riders: [{ key: 'case', ticks: 1, answers: ['answer@2'] }] })
    const unanswered = basisOf({ ...shared, riders: [{ key: 'case@1?answer', ticks: 2, answers: [] }] })
    expect(answered).not.toBe(unanswered)
  })

  const riders = [{ key: 't1', ticks: 3, answers: [] }]
  let basis = ''
  beforeAll(() => {
    basis = basisOf({ rules: 'r', isReachedUntold: false, riders, reads: 'd' })
  })

  it('changes when a rider comes to answer a question, whose own catch the verdict then records', { meta: { steps: 0 } }, () => {
    expect(basisOf({ rules: 'r', isReachedUntold: false, riders: [{ key: 't1', ticks: 3, answers: ['tell|a.ts|f|0|x'] }], reads: 'd' })).not.toBe(basis)
  })

  it('changes when the units read change', { meta: { steps: 0 } }, () => {
    expect(basisOf({ rules: 'r', isReachedUntold: false, riders, reads: 'e' })).not.toBe(basis)
  })

  it('changes when another test comes to reach the site', { meta: { steps: 0 } }, () => {
    expect(basisOf({ rules: 'r', isReachedUntold: false, riders: [...riders, { key: 't2', ticks: 1, answers: [] }], reads: 'd' })).not.toBe(basis)
  })

  it('changes when tests come to reach a site none rides, which then survives rather than goes unreached', { meta: { steps: 0 } }, () => {
    expect(basisOf({ rules: 'r', isReachedUntold: true, riders: [], reads: 'd' })).not.toBe(basisOf({ rules: 'r', isReachedUntold: false, riders: [], reads: 'd' }))
  })

  it("changes when a rider's baseline cost moves, which sets its step limit", { meta: { steps: 0 } }, () => {
    expect(basisOf({ rules: 'r', isReachedUntold: false, riders: [{ key: 't1', ticks: 4, answers: [] }], reads: 'd' })).not.toBe(basis)
  })
})

describe('unitKeyOf', () => {
  it("keys a file's top level by its path alone and a function by its name", { meta: { steps: 0 } }, () => {
    expect([unitKeyOf('a.ts', ''), unitKeyOf('a.ts', 'f')]).toEqual(['["a.ts",""]', '["a.ts","f"]'])
  })
})

describe('planCacheKeyOf', () => {
  const project = {
    files: [
      { path: 'src/a.ts', hash: '1' },
      { path: 'src/a.test.ts', hash: '2' },
    ],
    settings: { entries: ['src/cli.ts'], jsx: false, steps: true, mutation: mutationSettingsInput.parse({}) },
    plugins: 'p',
    tool: 't',
  }

  it('gives an unchanged project the key its last plan was kept under', { meta: { steps: 0 } }, () => {
    expect(planCacheKeyOf(project)).toBe(planCacheKeyOf({ ...project, files: [...project.files] }))
  })

  it.each([
    [
      'a source or test file changes',
      {
        files: [
          { path: 'src/a.ts', hash: '9' },
          { path: 'src/a.test.ts', hash: '2' },
        ],
      },
    ],
    ['a file is added', { files: [...project.files, { path: 'src/b.ts', hash: '3' }] }],
    ['an entry changes', { settings: { ...project.settings, entries: [] } }],
    ['jsx changes', { settings: { ...project.settings, jsx: true } }],
    ['steps changes', { settings: { ...project.settings, steps: false } }],
    ['a mutation setting changes', { settings: { ...project.settings, mutation: mutationSettingsInput.parse({ excludedCalls: ['cva'] }) } }],
    ['a fork plugin changes', { plugins: 'q' }],
    ["crush's own planning code changes", { tool: 'u' }],
  ])('moves when %s', { meta: { steps: 0 } }, (_change, changed) => {
    expect(planCacheKeyOf({ ...project, ...changed })).not.toBe(planCacheKeyOf(project))
  })
})

describe('rulesKeyOf', () => {
  const rules = { version: '16', tool: 't', settings: { include: ['src/**/*.test.ts'], entries: ['src/cli.ts'], jsx: false, exclude: [], removableTests: 'answers', steps: true, forks: [] } }

  it('gives unchanged rules the key their verdicts were judged under', { meta: { steps: 0 } }, () => {
    expect(rulesKeyOf(rules)).toBe(rulesKeyOf({ ...rules, settings: { ...rules.settings } }))
  })

  it.each([
    ['the record version changes', { version: '17' }],
    ["crush's own code changes", { tool: 'u' }],
    ['a setting changes', { settings: { ...rules.settings, steps: false } }],
  ])('moves when %s', { meta: { steps: 0 } }, (_change, changed) => {
    expect(rulesKeyOf({ ...rules, ...changed })).not.toBe(rulesKeyOf(rules))
  })
})
