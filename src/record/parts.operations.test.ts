import { describe, expect, it } from 'vite-plus/test'
import { byPath, hitTextOf, partFrom, partTextOf } from './parts.operations.ts'

type PartRows = Parameters<typeof partTextOf>[0]
type Part = Parameters<typeof partFrom>[0]

const rowsWith = (changed: Partial<PartRows>): PartRows => {
  return { runs: [], taken: [], entered: [], passes: [], reads: [], outside: [], changed: [], properties: [], ...changed }
}

const partWith = (changed: Partial<Part>): Part => {
  const runs = [{ testKey: 't', ns: 1 }]
  return { runs, taken: [], entered: [], reads: [], passes: [], outside: [], changed: [], properties: [], siteOf: new Map([['planned', 1]]), ...changed }
}

describe('All Part Tests', () => {
  describe('byPath', () => {
    it('sorts parts by their file and leaves the given list alone', { meta: { steps: 0 } }, () => {
      const parts = [{ file: 'b.ts' }, { file: 'a.ts' }]
      expect([byPath(parts).map(({ file }) => file), parts.map(({ file }) => file)]).toEqual([
        ['a.ts', 'b.ts'],
        ['b.ts', 'a.ts'],
      ])
    })
  })

  describe('partTextOf', () => {
    it('reads rows alike whatever order they, their fields or their hits are listed in', { meta: { steps: 6 } }, () => {
      const left = partTextOf(rowsWith({ runs: [{ a: 1, b: 2 }, { a: 3 }], taken: ['x', 'y'] }))
      const right = partTextOf(rowsWith({ runs: [{ a: 3 }, { b: 2, a: 1 }], taken: ['y', 'x'] }))
      expect(left).toBe(right)
    })

    it('reads a flag as the integer stored for it', { meta: { steps: 2 } }, () => {
      expect(partTextOf(rowsWith({ runs: [{ passed: true }] }))).toBe(partTextOf(rowsWith({ runs: [{ passed: 1 }] })))
    })

    it('tells apart the same row in two tables', { meta: { steps: 2 } }, () => {
      expect(partTextOf(rowsWith({ outside: [{ path: 'a.ts' }] }))).not.toBe(partTextOf(rowsWith({ changed: [{ path: 'a.ts' }] })))
    })
  })

  describe('partFrom', () => {
    const empty = partFrom(partWith({}))

    it('leaves out timings, so two runs of the same tests agree', { meta: { steps: 1 } }, () => {
      expect(partFrom(partWith({ runs: [{ testKey: 't', ns: 9 }] }))).toBe(empty)
    })

    it('keeps a hit of a planned site by a test this file ran', { meta: { steps: 5 } }, () => {
      const part = partFrom(partWith({ taken: [{ siteKey: 'planned', side: 'true', testKey: 't' }] }))
      expect(part).toBe(partTextOf(rowsWith({ runs: [{ testKey: 't' }], taken: [hitTextOf(1, 'true', 't')] })))
    })

    it('leaves out a hit of a site no plan names and one by a test of another file', { meta: { steps: 7 } }, () => {
      const unplanned = partFrom(partWith({ taken: [{ siteKey: 'gone', side: 'true', testKey: 't' }] }))
      const foreign = partFrom(partWith({ taken: [{ siteKey: 'planned', side: 'true', testKey: 'other' }] }))
      expect([unplanned, foreign]).toEqual([empty, empty])
    })

    it('keeps passes of a planned site alone', { meta: { steps: 7 } }, () => {
      expect(partFrom(partWith({ passes: [{ siteKey: 'planned', side: 'true', passes: 2 }] }))).not.toBe(empty)
      expect(partFrom(partWith({ passes: [{ siteKey: 'gone', side: 'true', passes: 2 }] }))).toBe(empty)
    })

    it('leaves out a function entered by a test of another file', { meta: { steps: 6 } }, () => {
      expect(partFrom(partWith({ entered: [{ unit: 'u', testKey: 't' }] }))).not.toBe(empty)
      expect(partFrom(partWith({ entered: [{ unit: 'u', testKey: 'other' }] }))).toBe(empty)
    })

    it('compares what it keeps of hits, passes, entries and loaded files', { meta: { steps: 48 } }, () => {
      const parts: Partial<Part>[] = [
        { taken: [{ siteKey: 'planned', side: 'true', testKey: 't' }] },
        { taken: [{ siteKey: 'planned', side: 'false', testKey: 't' }] },
        { passes: [{ siteKey: 'planned', side: 'true', passes: 1 }] },
        { passes: [{ siteKey: 'planned', side: 'false', passes: 1 }] },
        { passes: [{ siteKey: 'planned', side: 'true', passes: 2 }] },
        { entered: [{ unit: 'u', testKey: 't' }] },
        { entered: [{ unit: 'v', testKey: 't' }] },
        { reads: [{ path: 'a.ts', hash: '1' }] },
        { reads: [{ path: 'b.ts', hash: '1' }] },
        { reads: [{ path: 'a.ts', hash: '2' }] },
        { outside: ['a.ts'] },
        { changed: ['a.ts'] },
        { properties: ['p'] },
        { properties: ['q'] },
      ]
      const texts = new Set(parts.map((each) => partFrom(partWith(each))))
      expect([texts.size, texts.has(empty)]).toEqual([parts.length, false])
    })

    it('counts a property named twice once', { meta: { steps: 4 } }, () => {
      expect(partFrom(partWith({ properties: ['p', 'p'] }))).toBe(partFrom(partWith({ properties: ['p'] })))
    })
  })
})
