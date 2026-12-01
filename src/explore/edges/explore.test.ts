// oxlint-disable typescript/no-unsafe-assignment -- this file handles values the code under test makes, passes or throws, which no static type names
import { unitKeyOf } from '../../record/record.operations.ts'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vite-plus/test'
import { __t as sharedTick, countersOf, limitedRun, stateOf } from '../../judge/counters.ts'
import { safe } from '../../utils/safe.ts'
import { countedOn, exploreExport as exportSearchOf, exploreProperty as propertySearchOf, exploresMeta, lineOf, type ExploreSlice } from './explore.ts'

const exploreExport = (input: Parameters<typeof exportSearchOf>[0] & ExploreSlice): ReturnType<ReturnType<typeof exportSearchOf>> => exportSearchOf(input)(input)
const exploreProperty = (input: Parameters<typeof propertySearchOf>[0] & ExploreSlice): ReturnType<ReturnType<typeof propertySearchOf>> => propertySearchOf(input)(input)

// A project folder holding one source, which a throw finding hashes and asks at.
const rootWith = (source: string): string => {
  const root = mkdtempSync(join(tmpdir(), 'crush-explore-'))
  writeFileSync(join(root, 'a.ts'), source)
  return root
}

// A seed and a limit counted on a clock that moves one millisecond each read, so a search tries the same inputs on every run, whatever the machine.
const settled = (): { seed: number; limitMs: number; now: () => number } => {
  let at = 0
  return { seed: 1, limitMs: 50, now: () => at++ }
}

describe('All Explore Edge Tests', () => {
  describe('property metadata', () => {
    it('accepts names longer than 64 characters for the property, relation, and twin fields', { meta: { steps: 0 } }, () => {
      const name = 'a'.repeat(65)
      const meta = { explores: name, twin: { first: name, second: name, related: name } }

      const parsed = exploresMeta.safeParse(meta)
      expect(parsed.success).toBe(true)
    })
  })

  describe('counted calls', () => {
    it('puts the counters back and keeps the sides of a call that throws, handing the throw on', { meta: { steps: 1 } }, () => {
      // Arrange
      const own = stateOf()
      own.current = 'a test'
      const { __t } = countersOf(own)
      const counts = new Map<string, number>()
      const refusal = new Error('refused')

      // Act
      const refusing = (): never => {
        __t(3, true)
        throw refusal
      }

      const { error } = countedOn(own)(counts, refusing, 0)

      // Assert
      expect([error, own.current, [...counts]]).toEqual([refusal, 'a test', [['7', 1]]])
    })

    it('puts the counters back after a call that throws a value with no text, handing back an error', { meta: { steps: 1 } }, () => {
      // Arrange
      const own = stateOf()
      own.current = 'a test'
      own.isCapturing = true

      // Act
      const throwing = (): never => {
        throw Object.create(null)
      }

      const { error } = countedOn(own)(new Map(), throwing, 0)

      // Assert
      expect([error?.message, own.current, own.isCapturing]).toEqual(['a thrown value with no text', 'a test', true])
    })

    it('stops a call that runs past its tick limit, naming it so, and puts the limit back after', { meta: { steps: 1 } }, () => {
      // Arrange
      const own = stateOf()
      const { __t } = countersOf(own)

      // Act
      // A call far past the limit that still ends, so a change that drops the limit finishes and fails here rather than looping where no rerun limit reaches.
      const looping = (): number => {
        for (let at = 0; at < 100_000; at++) __t(3, true)
        return 0
      }

      const { error, isPastLimit } = countedOn(own)(new Map(), looping, 50)

      // Assert
      expect([error instanceof Error, isPastLimit, own.limit, own.isLimitHit]).toEqual([true, true, 0, false])
    })

    it('keeps no call capture would record while an explored call runs, turning capture back on after', { meta: { steps: 0 } }, () => {
      // Arrange
      const own = stateOf()
      own.isCapturing = true
      const seen: boolean[] = []

      // Act
      countedOn(own)(new Map(), () => seen.push(own.isCapturing), 0)

      // Assert
      expect([seen, own.isCapturing]).toEqual([[false], true])
    })
  })

  describe('properties', () => {
    it('hands a property a number its test passed as the number itself', { meta: { steps: 4465, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const module = { p: (input: unknown): string => (typeof input === 'number' ? 'passed' : 'failed') }

      // Act
      const finding = exploreProperty({ file: 'a.test.ts', source: '', module, meta: { explores: 'p' }, seeds: [[3]], ...settled() })

      // Assert
      expect(finding).toEqual({ finding: null, isSearched: true, stopped: null })
    })

    it('refuses a property that answers what is no verdict, as a bigint', { meta: { steps: 72 } }, () => {
      // Arrange
      const module = { p: (): bigint => 1n }

      // Act
      const finding = exploreProperty({ file: 'a.test.ts', source: '', module, meta: { explores: 'p' }, seeds: [[3]], ...settled() })

      // Assert
      expect(finding).toEqual(new Error('an explore property answered {"$crush":"bigint","value":"1"}, which is no verdict'))
    })

    it('refuses a two-run property whose relation throws', { meta: { steps: 529 } }, () => {
      // Arrange
      const module = {
        p: (): string => 'passed',
        r: (): boolean => {
          throw new Error('broken')
        },
      }
      const meta = { explores: 'p', twin: { first: 'a', second: 'b', related: 'r' } }

      // Act
      const finding = exploreProperty({ file: 'a.test.ts', source: '', module, meta, seeds: [[{ a: 1, b: 1 }]], ...settled() })

      // Assert
      expect(finding).toEqual(new Error("a.test.ts's relation r threw: broken"))
    })
  })

  describe('promises', () => {
    it('refuses an async property that rejects, leaving no rejection unhandled', { meta: { steps: 1 } }, () => {
      // Arrange
      const module = { p: async (): Promise<never> => await Promise.reject(new Error('later')) }

      // Act
      const finding = exploreProperty({ file: 'a.test.ts', source: '', module, meta: { explores: 'p' }, seeds: [[3]], ...settled() })

      // Assert
      expect(finding).toEqual(new Error("a.test.ts's property p answered a promise, which explore cannot wait on"))
    })

    it('calls an export that answers with a thenable fulfilling as it is attached once', { meta: { steps: 1 } }, () => {
      // Arrange
      const root = rootWith('export const f = () => {}\n')
      let calls = 0
      const module = {
        f: (): object => {
          calls++
          // oxlint-disable-next-line unicorn/no-thenable -- the export under test answers with a thenable, as project code may
          return { then: (fulfil: (value: number) => void): void => fulfil(1) }
        },
      }

      // Act
      exploreExport({ root, key: unitKeyOf('a.ts', 'f'), module, seeds: [[1], [2]], covered: new Set(), ...settled() })

      // Assert
      expect(calls).toBe(1)
    })

    it('refuses a two-run property whose relation answers with a promise, leaving no rejection unhandled', { meta: { steps: 390 } }, () => {
      // Arrange
      const module = { p: (): string => 'passed', r: async (): Promise<never> => await Promise.reject(new Error('later')) }
      const meta = { explores: 'p', twin: { first: 'a', second: 'b', related: 'r' } }

      // Act
      const finding = exploreProperty({ file: 'a.test.ts', source: '', module, meta, seeds: [[{ a: { n: 1 }, b: { n: 1 } }]], ...settled() })

      // Assert
      expect(finding).toEqual(new Error("a.test.ts's relation r answered a promise, which explore cannot wait on"))
    })

    it('calls an export that answers with a promise of another realm once', { meta: { steps: 1 } }, () => {
      // Arrange
      const root = rootWith('export const f = () => {}\n')
      let calls = 0
      const foreign = runInNewContext('Promise')
      const module = {
        f: (): unknown => {
          calls++
          const resolve: unknown = Reflect.get(Object(foreign), 'resolve')
          return typeof resolve === 'function' ? Reflect.apply(resolve, foreign, [1]) : null
        },
      }

      // Act
      exploreExport({ root, key: unitKeyOf('a.ts', 'f'), module, seeds: [[1], [2]], covered: new Set(), ...settled() })

      // Assert
      expect(calls).toBe(1)
    })
  })

  describe('limits', () => {
    it('stops an export a call of which runs past the rerun limit of its longest seed, naming why', { meta: { steps: 51177, stepsReason: 'only a call run past the rerun limit shows the stop' } }, () => {
      // Arrange
      const root = rootWith('export const f = (n) => n\n')
      // Each call ticks the shared counters 1000 times for each power of two its argument reaches, so a seed of 1 sets a limit a larger draw passes.
      const module = {
        f: (n: number): number => {
          for (let at = 0; at < 1000 * 2 ** Math.abs(n); at++) sharedTick(0, true)
          return n
        },
      }

      // Act
      const { stopped } = exploreExport({ root, key: unitKeyOf('a.ts', 'f'), module, seeds: [[1]], covered: new Set(), ...settled(), limitMs: 500 })

      // Assert
      expect(stopped).toBe('a call ran past its limit')
    })

    it('stops a property a call of which runs past the rerun limit of its longest seed, naming why', { meta: { steps: 51177, stepsReason: 'only a call run past the rerun limit shows the stop' } }, () => {
      // Arrange
      // Each call ticks the shared counters 1000 times for each power of two its input reaches, so a seed of 1 sets a limit a larger draw passes.
      const module = {
        p: (n: number): string => {
          for (let at = 0; at < 1000 * 2 ** Math.abs(n); at++) sharedTick(0, true)
          return 'passed'
        },
      }

      // Act
      const explored = exploreProperty({ file: 'a.test.ts', source: '', module, meta: { explores: 'p' }, seeds: [[1]], ...settled(), limitMs: 500 })

      // Assert
      expect(explored).toEqual({ finding: null, isSearched: false, stopped: 'a call ran past its limit' })
    })

    it('stops a two-run property whose relation runs past the rerun limit of its longest seed, naming why', { meta: { steps: 947 } }, () => {
      // Arrange
      // The relation ticks 1000 times for each power of two the first side's number reaches, so a seed of 1 sets a limit a larger draw passes.
      const module = {
        p: (): string => 'passed',
        r: (input: { a: { n: number } }): boolean => {
          for (let at = 0; at < 1000 * 2 ** Math.abs(input.a.n); at++) sharedTick(0, true)
          return true
        },
      }
      const meta = { explores: 'p', twin: { first: 'a', second: 'b', related: 'r' } }

      // Act
      const explored = exploreProperty({ file: 'a.test.ts', source: '', module, meta, seeds: [[{ a: { n: 1 }, b: { n: 1 } }]], ...settled(), limitMs: 500 })

      // Assert
      expect(explored).toEqual({ finding: null, isSearched: false, stopped: 'a call ran past its limit' })
    })

    it('stops a two-run property whose first variation, mirrored from a cheap seed, runs past the limit of that seed', { meta: { steps: 23201, stepsReason: 'only a call run past the rerun limit shows the stop' } }, () => {
      // Arrange
      // The property ticks 1000 times for each power of two its second side reaches, so the seed's second side of 1 is cheap and the first side mirrored onto it is dear.
      const module = {
        p: (input: { a: { n: number }; b: { n: number } }): string => {
          for (let at = 0; at < 1000 * 2 ** Math.abs(input.b.n); at++) sharedTick(0, true)
          return 'passed'
        },
        r: (): boolean => true,
      }
      const meta = { explores: 'p', twin: { first: 'a', second: 'b', related: 'r' } }

      // Act
      const explored = exploreProperty({ file: 'a.test.ts', source: '', module, meta, seeds: [[{ a: { n: 12 }, b: { n: 1 } }]], ...settled(), limitMs: 500 })

      // Assert
      expect(explored).toEqual({ finding: null, isSearched: false, stopped: 'a call ran past its limit' })
    })

    it('stops a two-run property whose first variation, mirrored from a cheap seed, runs past the limit of that seed', { meta: { steps: 23201, stepsReason: 'only a call run past the rerun limit shows the stop' } }, () => {
      // Arrange
      // The property ticks 1000 times for each power of two its second side reaches, so the seed's second side of 1 is cheap and the first side mirrored onto it is dear.
      const module = {
        p: (input: { a: { n: number }; b: { n: number } }): string => {
          for (let at = 0; at < 1000 * 2 ** Math.min(8, Math.abs(input.b.n)); at++) sharedTick(0, true)
          return 'passed'
        },
        r: (): boolean => true,
      }
      const meta = { explores: 'p', twin: { first: 'a', second: 'b', related: 'r' } }

      // Act
      const explored = exploreProperty({ file: 'a.test.ts', source: '', module, meta, seeds: [[{ a: { n: 12 }, b: { n: 1 } }]], ...settled(), limitMs: 500 })

      // Assert
      expect(explored).toEqual({ finding: null, isSearched: false, stopped: 'a call ran past its limit' })
    })

    it('puts the limit back before the throw of a stopped call reaches its caller, so a catch that ticks runs on', { meta: { steps: 1 } }, () => {
      // Arrange
      const own = stateOf()
      const { __t } = countersOf(own)
      // A call far past the limit that still ends, so a change that drops the limit finishes and fails here rather than looping where no rerun limit reaches.
      const looping = (): number => {
        for (let at = 0; at < 100_000; at++) __t(3, true)
        return 0
      }

      // Act
      const { error } = safe(() => limitedRun(own, 50, looping))
      const { error: tickError } = safe(() => __t(3, true))

      // Assert
      expect([error instanceof Error, tickError, own.limit]).toEqual([true, null, 0])
    })
  })

  describe('relations', () => {
    it('keeps a failing seed as the finding, calling a relation that would throw no more after it', { meta: { steps: 343 } }, () => {
      // Arrange
      let calls = 0
      const module = {
        p: (): string => 'failed',
        r: (): boolean => {
          calls++
          throw new Error('broken')
        },
      }
      const meta = { explores: 'p', twin: { first: 'a', second: 'b', related: 'r' } }

      // Act
      const explored = exploreProperty({ file: 'a.test.ts', source: '', module, meta, seeds: [[{ a: { n: 1 }, b: { n: 1 } }]], ...settled() })

      // Assert
      expect([explored instanceof Error, calls]).toEqual([false, 0])
    })

    it('calls a relation that throws once, refusing the property', { meta: { steps: 391 } }, () => {
      // Arrange
      let calls = 0
      const module = {
        p: (): string => 'passed',
        r: (): boolean => {
          calls++
          throw new Error('broken')
        },
      }
      const meta = { explores: 'p', twin: { first: 'a', second: 'b', related: 'r' } }

      // Act
      exploreProperty({ file: 'a.test.ts', source: '', module, meta, seeds: [[{ a: { n: 1 }, b: { n: 1 } }]], ...settled() })

      // Assert
      expect(calls).toBe(1)
    })
  })

  describe('exports', () => {
    it('counts an export searched only once a call of it ran, as no budget leaves it unsearched', { meta: { steps: 4465, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const root = rootWith('export const f = (n) => n\n')
      const module = { f: (n: number): number => n }

      // Act
      const runs = [0, 50].map((limitMs) => exploreExport({ root, key: unitKeyOf('a.ts', 'f'), module, seeds: [[1]], covered: new Set(), ...settled(), limitMs }).isSearched)

      // Assert
      expect(runs).toEqual([false, true])
    })

    it('calls an export that answers with a promise once, counting it unsearched and leaving no rejection unhandled', { meta: { steps: 1 } }, () => {
      // Arrange
      const root = rootWith('export const f = async () => {}\n')
      let calls = 0
      const module = {
        f: async (): Promise<never> => {
          calls++
          return await Promise.reject(new Error('later'))
        },
      }

      // Act
      const explored = exploreExport({ root, key: unitKeyOf('a.ts', 'f'), module, seeds: [[1], [2]], covered: new Set(), ...settled() })

      // Assert
      expect([explored, calls]).toEqual([{ finding: null, isSearched: false, stopped: 'it answers with a promise, which explore cannot wait on' }, 1])
    })

    it('finds nothing in an export that throws a value no Error, which carries no site to ask at', { meta: { steps: 4708, stepsReason: 'a seeded draw shows each outcome only over many draws' } }, () => {
      // Arrange
      const root = rootWith('// head\nexport const f = (n) => n\n')
      const module = {
        f: (): never => {
          throw 'bad'
        },
      }

      // Act
      const { finding } = exploreExport({ root, key: unitKeyOf('a.ts', 'f'), module, seeds: [[1]], covered: new Set(), ...settled() })

      // Assert
      expect(finding).toEqual(null)
    })
  })

  describe('lines', () => {
    it('finds an export by its whole name, never by a longer one it begins', { meta: { steps: 5 } }, () => {
      expect(lineOf(['export const prop = 1', 'export const p = 2'].join('\n'), 'p')).toBe(2)
    })

    it('locates re-exports, let declarations and names with a dollar sign', { meta: { steps: 9 } }, () => {
      expect(lineOf('const prop = () => 1\nexport { prop }', 'prop')).toBe(2)
      expect(lineOf('export let prop = () => 1', 'prop')).toBe(1)
      expect(lineOf('export const $prop = () => 1', '$prop')).toBe(1)
    })
  })
})
