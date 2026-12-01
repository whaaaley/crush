import { beforeAll, describe, expect, it } from 'vite-plus/test'
import { checkedFilePattern, checksFile, firstDifference, overflows, parsedAsModule, problemsOf, skipOf, skipsFolder, summaryOf, type Tally, tallyOf } from './parity.operations.ts'

describe('All Parity Tests', () => {
  describe('files', () => {
    it('the checked file pattern matches script and TypeScript extensions only', { meta: { steps: 0 } }, () => {
      expect(['a.ts', 'a.tsx', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs', 'a.mts', 'a.json'].filter((name) => checkedFilePattern.test(name))).toEqual(['a.ts', 'a.tsx', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs'])
    })

    it('a declaration file is skipped', { meta: { steps: 4 } }, () => {
      expect([checksFile('a.d.ts', 10), checksFile('a.ts', 10)]).toEqual([false, true])
    })

    it('a file of a million bytes or more is skipped', { meta: { steps: 4 } }, () => {
      expect([checksFile('a.js', 999_999), checksFile('a.js', 1_000_000)]).toEqual([true, false])
    })

    it('node_modules and dotted folders are skipped', { meta: { steps: 3 } }, () => {
      expect(['node_modules', '.git', 'src'].map(skipsFolder)).toEqual([true, true, false])
    })
  })

  describe('source types', () => {
    it('a .cjs file is skipped as CommonJS', { meta: { steps: 1 } }, () => {
      expect(skipOf('a.cjs')).toBe('commonjs')
    })

    it('a .jsx or .tsx file is skipped as JSX', { meta: { steps: 2 } }, () => {
      expect(['a.jsx', 'a.tsx'].map(skipOf)).toEqual(['jsx', 'jsx'])
    })

    it('every other file is compared as a module, a plain .js file included', { meta: { steps: 3 } }, () => {
      expect(['a.js', 'a.mjs', 'a.ts'].map(skipOf)).toEqual([null, null, null])
    })

    it('only a stack overflow overflows', { meta: { steps: 3 } }, () => {
      expect([new RangeError('Maximum call stack size exceeded'), new RangeError('Invalid array length'), new Error('Maximum call stack size exceeded')].map(overflows)).toEqual([true, false, false])
    })

    it('a file without import or export is parsed as a module', { meta: { steps: 0 } }, () => {
      expect(parsedAsModule('const a = 1', 'a.js').program.sourceType).toBe('module')
    })
  })

  describe('differences', () => {
    it('equal views have no difference', { meta: { steps: 11 } }, () => {
      expect(firstDifference({ ours: [['module', 'a']], theirs: [['module', 'a']], noun: 'scope', oracle: 'eslint-scope' })).toBeNull()
    })

    it('the first differing token is named with its entry', { meta: { steps: 18 } }, () => {
      const ours = [['global'], ['module', 'aR@0>-', 'bR@4>-']]
      const theirs = [['global'], ['module', 'aR@0>Variable@0', 'bR@9>-']]
      expect(firstDifference({ ours, theirs, noun: 'scope', oracle: 'eslint-scope' })).toBe('scope 2: crush aR@0>-, eslint-scope aR@0>Variable@0')
    })

    it('an entry longer on one side names the token the other lacks', { meta: { steps: 10 } }, () => {
      expect(firstDifference({ ours: [['s1>']], theirs: [['s1>', 's2>']], noun: 'code path', oracle: 'ESLint' })).toBe('code path 1: crush nothing, ESLint s2>')
    })

    it('a missing entry is named by the counts', { meta: { steps: 10 } }, () => {
      expect(firstDifference({ ours: [['global']], theirs: [['global'], ['function']], noun: 'scope', oracle: 'eslint-scope' })).toBe('crush has 1 scopes, eslint-scope 2')
    })
  })

  describe('run problems', () => {
    const tally = (counts: Partial<Tally>): Tally => ({ ...tallyOf(), ...counts })
    let agreeing: Record<string, Tally> = {}
    beforeAll(() => {
      agreeing = { 'code paths': tally({ same: 3 }), scopes: tally({ same: 3 }) }
    })

    it('a complete run where every compared file agrees has no problem', { meta: { steps: 13 } }, () => {
      expect(problemsOf({ total: 4, read: 4, undecodable: 0, tallies: agreeing })).toEqual([])
    })

    it('a differing file is a problem', { meta: { steps: 13 } }, () => {
      const tallies = { ...agreeing, scopes: tally({ same: 2, differ: 1 }) }
      expect(problemsOf({ total: 3, read: 3, undecodable: 0, tallies })).toEqual(['scopes: 1 differ'])
    })

    it('a file a port or oracle threw on is a problem', { meta: { steps: 13 } }, () => {
      const tallies = { ...agreeing, 'code paths': tally({ same: 2, failed: 1 }) }
      expect(problemsOf({ total: 3, read: 3, undecodable: 0, tallies })).toEqual(['code paths: 1 failed'])
    })

    it("a stack overflow in crush's port is a problem", { meta: { steps: 13 } }, () => {
      const tallies = { ...agreeing, scopes: tally({ same: 2, crushOverflowed: 1 }) }
      expect(problemsOf({ total: 3, read: 3, undecodable: 0, tallies })).toEqual(['scopes: 1 overflowed in crush'])
    })

    it('a stack overflow in an oracle alone is not a problem', { meta: { steps: 13 } }, () => {
      const tallies = { ...agreeing, scopes: tally({ same: 2, oracleOverflowed: 1 }) }
      expect(problemsOf({ total: 3, read: 3, undecodable: 0, tallies })).toEqual([])
    })

    it('an undecodable file is a problem', { meta: { steps: 13 } }, () => {
      expect(problemsOf({ total: 4, read: 4, undecodable: 1, tallies: agreeing })).toEqual(['1 undecodable'])
    })

    it('a run the budget stopped is a problem', { meta: { steps: 13 } }, () => {
      expect(problemsOf({ total: 5, read: 4, undecodable: 0, tallies: agreeing })).toEqual(['stopped after 4 of 5 files'])
    })

    it('a check that compared no file is a problem even when the other compared some', { meta: { steps: 14 } }, () => {
      const tallies = { ...agreeing, scopes: tally({ crushOverflowed: 3 }) }
      expect(problemsOf({ total: 3, read: 3, undecodable: 0, tallies })).toEqual(['scopes: 3 overflowed in crush', 'scopes: no file compared'])
    })
  })

  describe('summaries', () => {
    it('a summary counts same, differing, failed and overflowed files by side', { meta: { steps: 0 } }, () => {
      expect(summaryOf('scopes', { same: 5, differ: 1, failed: 3, crushOverflowed: 2, oracleOverflowed: 1 })).toBe('scopes: 5 same, 1 differ, 3 failed, 2 overflowed in crush, 1 in the oracle')
    })

    it('a fresh tally counts nothing on any side', { meta: { steps: 0 } }, () => {
      expect(summaryOf('scopes', tallyOf())).toBe('scopes: 0 same, 0 differ, 0 failed, 0 overflowed in crush, 0 in the oracle')
    })
  })
})
