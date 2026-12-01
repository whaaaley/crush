import { describe, expect, it } from 'vite-plus/test'
import { forksOf } from '../decisions/decisions.ts'
import { cfgOf } from '../graph/cfg/cfg.ts'
import { parsedOf } from '../utils/ast.testing.ts'
import { itemAt } from '../utils/lookup.ts'
import { dataOf } from '../utils/safe.testing.ts'
import { forksFor, replaced } from './crush.ts'

const forksIn = (source: string): ReturnType<typeof forksOf> => forksOf(dataOf(cfgOf({ source, parsed: parsedOf(source, 'a.ts'), project: new Map() })).decisions)

describe('forksFor', () => {
  it('keeps only the forks of the kinds a crush names', { meta: { steps: 4557 } }, () => {
    const forks = forksIn('const f = (a, b) => { if (a) g(); return b ? 1 : 2 }')
    expect(forksFor({ decisionKinds: ['ternary'] }, forks).map(({ kind }) => kind)).toEqual(['ternary'])
  })
})

describe('replaced', () => {
  it('makes a site of one edit spanning the code it replaces, with nothing to dedent', { meta: { steps: 2887 } }, () => {
    const fork = itemAt(forksIn('const f = (a) => { if (a) g() }'), 0)
    expect(replaced(fork, 'true', true, { start: 3, end: 7 }, 'x')).toEqual({ decision: fork.id, start: 3, end: 7, side: 'true', forced: true, edits: [{ start: 3, end: 7, text: 'x' }], dedents: [] })
  })
})
