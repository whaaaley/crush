import { describe, expect, it } from 'vite-plus/test'
import { questionId, questionIdPattern, questionInput } from './questions.schema.ts'

describe('questionIdPattern', () => {
  it('still reads the id of a same-result question, which an old justification may name', { meta: { steps: 0 } }, () => {
    expect(questionIdPattern.test('same-result|src/a.ts|f|0|a > 1')).toBe(true)
  })

  it('matches a known kind with five fields, escapes inside them and an empty function', { meta: { steps: 0 } }, () => {
    expect(['tell|src/a.ts|f|0|a > 1', 'reach|src/a%7Cb.ts||2|a %25 2'].map((id) => questionIdPattern.test(id))).toEqual([true, true])
  })

  it('refuses an unknown kind, a raw percent, a missing field or a position that is no number', { meta: { steps: 0 } }, () => {
    const ids = ['guess|src/a.ts|f|0|a', 'tell|src/a%.ts|f|0|a', 'tell|src/a.ts|f|0', 'tell|src/a.ts|f|x|a']
    expect(ids.map((id) => questionIdPattern.test(id))).toEqual([false, false, false, false])
  })
})

describe('ids', () => {
  it('an id of a known kind with every part parses', { meta: { steps: 0 } }, () => {
    expect(questionId.parse('tell|src/a.ts|f|0|a > 1')).toEqual('tell|src/a.ts|f|0|a > 1')
  })

  it('accepts escaped separators and percent signs in the fields', { meta: { steps: 0 } }, () => {
    const id = 'reach|src/a%7Cb.ts||2|a %7C b %25 2'
    expect(questionId.parse(id)).toBe(id)
  })

  it('refuses a raw separator in the code field', { meta: { steps: 0 } }, () => {
    expect(() => questionId.parse('reach|src/a.ts||2|a | b')).toThrow('Invalid string')
  })

  it('counts an escaped character once towards the length limit', { meta: { steps: 0 } }, () => {
    const id = `tell|a.ts|f|0|${'%7C'.repeat(1024)}`
    expect(questionId.parse(id)).toBe(id)
  })

  it('an unknown kind is refused', { meta: { steps: 0 } }, async () => {
    await expect(async () => questionId.parse('bend|src/a.ts|f|0|a')).rejects.toThrow('Invalid string')
  })

  it('an empty file is refused', { meta: { steps: 0 } }, async () => {
    await expect(async () => questionId.parse('tell||f|0|a')).rejects.toThrow('Invalid string')
  })

  it('an occurrence that is no count is refused', { meta: { steps: 0 } }, async () => {
    await expect(async () => questionId.parse('tell|src/a.ts|f|x|a')).rejects.toThrow('Invalid string')
  })

  it('empty code is refused', { meta: { steps: 0 } }, async () => {
    await expect(async () => questionId.parse('tell|src/a.ts|f|0|')).rejects.toThrow('Invalid string')
  })

  it('an id past its bound is refused', { meta: { steps: 0 } }, async () => {
    await expect(async () => questionId.parse(`tell|src/a.ts|f|0|${'a'.repeat(2048)}`)).rejects.toThrow('Too big')
  })
})

describe('items', () => {
  it('an item with its replacement parses', { meta: { steps: 0 } }, () => {
    expect(questionInput.parse({ kind: 'tell', file: 'src/a.ts', function: 'f', code: 'a', replacement: 'b' })).toEqual({ kind: 'tell', file: 'src/a.ts', function: 'f', code: 'a', replacement: 'b' })
  })

  it('an empty file is refused', { meta: { steps: 0 } }, async () => {
    await expect(async () => questionInput.parse({ kind: 'reach', file: '', function: 'f', code: 'a', replacement: '' })).rejects.toThrow('Too small')
  })

  it('empty code is refused', { meta: { steps: 0 } }, async () => {
    await expect(async () => questionInput.parse({ kind: 'reach', file: 'src/a.ts', function: 'f', code: '', replacement: '' })).rejects.toThrow('Too small')
  })

  it('an unknown kind is refused', { meta: { steps: 0 } }, async () => {
    await expect(async () => questionInput.parse({ kind: 'other', file: 'src/a.ts', function: 'f', code: 'a', replacement: '' })).rejects.toThrow('Invalid option')
  })
})
