import { describe, expect, it } from 'vite-plus/test'
import { collapseInput, collapseOutput } from './collapse.schema.ts'

const fallen = { edits: [{ start: 0, end: 1, text: '' }], dedents: [{ start: 0, end: 1, by: 2 }] }

describe('collapseInput', () => {
  it('parses a source with a fallen crush', { meta: { steps: 0 } }, () => {
    const input = { path: 'a.ts', source: 'x', fallen: [fallen] }
    expect(collapseInput.parse(input)).toEqual(input)
  })

  it('parses a source at its cap', { meta: { steps: 0 } }, () => {
    const input = { path: 'a.ts', source: 'x'.repeat(1_048_576), fallen: [] }
    expect(collapseInput.parse(input).source.length).toBe(1_048_576)
  })

  it('refuses a source past its cap', { meta: { steps: 0 } }, () => {
    expect(() => collapseInput.parse({ path: 'a.ts', source: 'x'.repeat(1_048_577), fallen: [] })).toThrow('Too big')
  })

  it('refuses an empty path', { meta: { steps: 0 } }, () => {
    expect(() => collapseInput.parse({ path: '', source: 'x', fallen: [] })).toThrow('Too small')
  })

  it('parses a path at its bound', { meta: { steps: 0 } }, () => {
    expect(collapseInput.parse({ path: 'a'.repeat(2048), source: 'x', fallen: [] }).path.length).toBe(2048)
  })

  it('refuses a path past its bound', { meta: { steps: 0 } }, () => {
    expect(() => collapseInput.parse({ path: 'a'.repeat(2049), source: 'x', fallen: [] })).toThrow('Too big')
  })

  it('refuses a crush with no edits, since a removal always changes the source', { meta: { steps: 0 } }, () => {
    expect(() => collapseInput.parse({ path: 'a.ts', source: 'x', fallen: [{ edits: [], dedents: [] }] })).toThrow('Too small')
  })

  it('refuses a negative offset', { meta: { steps: 0 } }, () => {
    expect(() => collapseInput.parse({ path: 'a.ts', source: 'x', fallen: [{ ...fallen, edits: [{ start: -1, end: 1, text: '' }] }] })).toThrow('Too small')
  })

  it('refuses a fractional offset', { meta: { steps: 0 } }, () => {
    expect(() => collapseInput.parse({ path: 'a.ts', source: 'x', fallen: [{ ...fallen, dedents: [{ start: 0, end: 1, by: 1.5 }] }] })).toThrow('expected int')
  })
})

describe('collapseOutput', () => {
  it('parses a collapse placing each crush by its index', { meta: { steps: 0 } }, () => {
    const output = { source: 'x', applied: [0], covered: [1], clashed: [2], broken: [3] }
    expect(collapseOutput.parse(output)).toEqual(output)
  })

  it('refuses a negative index', { meta: { steps: 0 } }, () => {
    expect(() => collapseOutput.parse({ source: 'x', applied: [-1], covered: [], clashed: [], broken: [] })).toThrow('Too small')
  })
})
