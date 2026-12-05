import { encodeReachKey } from '../graph/symbols/keys.ts'
import { unitKeyOf } from '../record/record.operations.ts'
import { describe, expect, it } from 'vite-plus/test'
import { edgesPathPattern, explorableOf, unexploredOf } from './targets.operations.ts'

describe('All Targets Tests', () => {
  describe('explorable exports', () => {
    // A graph where `a.ts#f` calls into `b.ts`, `c.ts#g` calls into an edges file, and `d.ts#h` reaches nothing else.
    const out = new Map([
      [encodeReachKey(['export', 'a.ts', 'f']), ['function:b.ts:1']],
      [encodeReachKey(['export', 'c.ts', 'g']), ['function:src/edges/db.ts:1']],
    ])
    const fileOf = new Map([
      [encodeReachKey(['export', 'a.ts', 'f']), 'a.ts'],
      ['function:b.ts:1', 'b.ts'],
      [encodeReachKey(['export', 'c.ts', 'g']), 'c.ts'],
      ['function:src/edges/db.ts:1', 'src/edges/db.ts'],
      [encodeReachKey(['export', 'd.ts', 'h']), 'd.ts'],
    ])

    it('skips an export whose calls reach an edges file', { meta: { steps: 43 } }, () => {
      // Act
      const explorable = explorableOf({ keys: [unitKeyOf('a.ts', 'f'), unitKeyOf('c.ts', 'g'), unitKeyOf('d.ts', 'h')], out, fileOf, paths: null })

      // Assert
      expect(explorable.map(({ key }) => key)).toEqual([unitKeyOf('a.ts', 'f'), unitKeyOf('d.ts', 'h')])
    })

    it('keeps only the exports that reach a given path or sit in one, for a related explore', { meta: { steps: 32 } }, () => {
      // Act
      const explorable = explorableOf({ keys: [unitKeyOf('a.ts', 'f'), unitKeyOf('d.ts', 'h')], out, fileOf, paths: new Set(['b.ts']) })

      // Assert
      expect(explorable).toEqual([{ key: unitKeyOf('a.ts', 'f'), files: ['a.ts', 'b.ts'] }])
    })

    it('keeps an export that sits in a given path', { meta: { steps: 11 } }, () => {
      // Act
      const explorable = explorableOf({ keys: [unitKeyOf('d.ts', 'h')], out, fileOf, paths: new Set(['d.ts']) })

      // Assert
      expect(explorable).toEqual([{ key: unitKeyOf('d.ts', 'h'), files: ['d.ts'] }])
    })
  })

  describe('edges paths', () => {
    it('matches a path inside an edges folder at any depth, and no other', { meta: { steps: 0 } }, () => {
      expect(['src/edges/db.ts', 'edges/a.ts', 'src/a/edges/b.ts', 'src/hedges/a.ts', 'src/edges.ts'].map((path) => edgesPathPattern.test(path))).toEqual([true, true, true, false, false])
    })
  })

  describe('unreached exports', () => {
    it('keeps an export no graph node names, by its own file alone', { meta: { steps: 9 } }, () => {
      expect(explorableOf({ keys: [unitKeyOf('n.ts', 'f')], out: new Map(), fileOf: new Map(), paths: null })).toEqual([{ key: unitKeyOf('n.ts', 'f'), files: ['n.ts'] }])
    })
  })

  describe('nothing explored', () => {
    it('names each export explore left out and why', { meta: { steps: 1 } }, () => {
      const lines = [
        'explore explored no target:',
        'a.ts#f: a call passed an argument the record could not keep',
        'b.ts#g: its calls reach an edges file, or no path the related explore names',
        'd.ts#i: it answers with a promise, which explore cannot wait on',
        'c.ts#h: the cap left it no call',
      ]
      expect(unexploredOf({ unreplayable: ['a.ts#f'], unexplorable: ['b.ts#g'], stopped: [{ key: 'd.ts#i', reason: 'it answers with a promise, which explore cannot wait on' }], unsearched: ['c.ts#h'] })).toEqual(lines.join('\n'))
    })

    it('says the tests called no export when there was none to leave out', { meta: { steps: 1 } }, () => {
      expect(unexploredOf({ unreplayable: [], unexplorable: [], stopped: [], unsearched: [] })).toBe('explore explored no target: the tests called no export')
    })
  })
})
