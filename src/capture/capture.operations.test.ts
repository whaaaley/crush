// oxlint-disable typescript/no-unsafe-assignment, typescript/no-unsafe-return -- this file handles values the code under test makes, passes or throws, which no static type names
import { generateKeySync, webcrypto } from 'node:crypto'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vite-plus/test'
import { decodedOf, encodedOf, fileUrlPattern, framePattern, snapshotLimit, snapshotOf, snapshotsOf, snapshotterOf, throwLocationOf, throwSiteOf, uncloned } from './capture.operations.ts'

// A snapshot's trip through the record and back.
const tripped = (value: unknown): unknown => decodedOf(encodedOf(snapshotOf(value)))

describe(
  'snapshotOf',
  {
    meta: {
      justifies: [
        {
          id: 'behavior|src/capture/capture.operations.ts|ownFieldsOf|0|null',
          basis: '7f297849bc6585cbb2e26620af8ff08e4b3b5bd87a0ed3f3f22ce61c1a656c49',
          reason: 'no change: a snapshot runs inside safe, so walking a field list that is true throws and reads as uncloned, as null does',
        },
      ],
    },
  },
  () => {
    it('keeps plain JSON data as itself', { meta: { steps: 191 } }, () => {
      expect(encodedOf(snapshotOf([{ a: [1, 'b', true, null] }]))).toBe('[{"a":[1,"b",true,null]}]')
    })

    it('takes a value as it is when called, so a later change cannot reach it', { meta: { steps: 84 } }, () => {
      const item = { n: 1 }
      const data = snapshotOf(item)
      item.n = 2
      expect(data).toEqual({ n: 1 })
    })

    it('keeps every value plain JSON cannot hold through the record', { meta: { steps: 268 } }, () => {
      const value = [undefined, 1n, Number.NaN, -Infinity, -0, new Map([['k', new Set([1])]]), new Date(0)]
      expect(tripped(value)).toEqual(value)
    })

    it('refuses a shared reference that would decode as two distinct objects', { meta: { steps: 132 } }, () => {
      const shared = new Set([1])
      const nested = snapshotOf([shared, shared])
      const args = snapshotsOf([shared, shared])
      expect(nested).toBe(uncloned)
      expect(args[1]).toBe(uncloned)
    })

    it('refuses a dictionary whose null prototype would change on replay', { meta: { steps: 25 } }, () => {
      const snapshot = snapshotOf(Object.create(null))
      expect(snapshot).toBe(uncloned)
    })

    it('refuses a boxed number even after its prototype is replaced', { meta: { steps: 42 } }, () => {
      const value = Object.setPrototypeOf(Object(7), Object.prototype)
      const replay = tripped(value)
      expect(replay).toBe(uncloned)
    })

    it('refuses a Map whose prototype was replaced with Object.prototype', { meta: { steps: 38 } }, () => {
      const value = Object.setPrototypeOf(new Map([['x', 1]]), Object.prototype)
      const replay = tripped(value)
      expect(replay).toBe(uncloned)
    })

    it('refuses a subclass of Date, Map or Set, whose class a replay would lose', { meta: { steps: 99 } }, () => {
      const values = [new (class extends Date {})(0), new (class extends Map<string, number> {})(), new (class extends Set<number> {})()]
      expect(values.map(tripped)).toEqual([uncloned, uncloned, uncloned])
    })

    it('refuses an object that only borrows the prototype of Date, Map or Set', { meta: { steps: 102 } }, () => {
      const values = [Object.create(Date.prototype), Object.create(Map.prototype), Object.create(Set.prototype)]
      expect(values.map(tripped)).toEqual([uncloned, uncloned, uncloned])
    })

    it('refuses a symbol key, which the record has no way to write, beside a plain one or alone', { meta: { steps: 161 } }, () => {
      const values = [{ price: 1, [Symbol('tag')]: 2 }, { [Symbol('tag')]: 2 }]
      expect(values.map(tripped)).toEqual([uncloned, uncloned])
    })

    it('refuses a Map or Set holding a key, value or member it cannot keep', { meta: { steps: 126 } }, () => {
      const values = [new Map([[(): number => 1, 1]]), new Map([[1, (): number => 1]]), new Set([(): number => 1])]
      expect(values.map(tripped)).toEqual([uncloned, uncloned, uncloned])
    })

    it('refuses a field a replay could not keep from being reconfigured', { meta: { steps: 86 } }, () => {
      const value = Object.defineProperty({}, 'price', { value: 1, enumerable: true, writable: true, configurable: false })
      expect(tripped(value)).toBe(uncloned)
    })

    it('refuses other branded built-ins even with Object.prototype', { meta: { steps: 372 } }, () => {
      const values = [new Uint8Array([7]), new ArrayBuffer(1), new DataView(new ArrayBuffer(1)), new WeakMap<object, unknown>(), new WeakSet<object>(), Promise.resolve(7), new Error('example'), /example/]
      const replays = values.map((value) => tripped(Object.setPrototypeOf(value, Object.prototype)))
      expect(replays).toEqual(values.map(() => uncloned))
    })

    it('keeps an own __proto__ field as writable data', { meta: { steps: 162 } }, () => {
      const value = { ['__proto__']: { n: 1 } }
      const snapshot = snapshotOf(value)
      const descriptor = Object.getOwnPropertyDescriptor(snapshot, '__proto__')
      expect(descriptor).toEqual({ value: { n: 1 }, enumerable: true, writable: true, configurable: true })
    })

    it('marks a value holding itself uncloned', { meta: { steps: 93 } }, () => {
      const looped: { self?: unknown } = {}
      looped.self = looped
      expect(snapshotOf(looped)).toBe(uncloned)
    })

    it('marks a class instance uncloned rather than keeping it as a plain object', { meta: { steps: 25 } }, () => {
      expect(snapshotOf(new URL('https://a.test'))).toBe(uncloned)
    })

    it('marks a sparse array uncloned rather than filling its holes', { meta: { steps: 22 } }, () => {
      // oxlint-disable-next-line no-sparse-arrays -- the hole is the case under test
      expect(snapshotOf([1, , 3])).toBe(uncloned)
    })

    it('refuses a hole masked by an extra own array property', { meta: { steps: 36 } }, () => {
      const value = Object.assign([0], { extra: 7 })
      Reflect.deleteProperty(value, 0)
      const replay = tripped(value)
      expect(replay).toBe(uncloned)
    })

    it('refuses an array index accessor without invoking it', { meta: { steps: 36 } }, () => {
      let reads = 0
      const value = Object.defineProperty([0], 0, { get: () => ++reads })
      const replay = tripped(value)
      expect([replay, reads]).toEqual([uncloned, 0])
    })

    it('refuses an invalid Date whose time cannot be stored', { meta: { steps: 31 } }, () => {
      const replay = tripped(new Date(Number.NaN))
      expect(replay).toBe(uncloned)
    })

    it('refuses a plain object whose own tag would be mistaken for an encoding', { meta: { steps: 80 } }, () => {
      const replay = tripped({ $crush: 'undefined', name: 'customer' })
      expect(replay).toBe(uncloned)
    })

    it('refuses object state the existing encodings would drop', { meta: { steps: 164 } }, () => {
      const nonextensible = Object.preventExtensions({})
      const readonly = Object.defineProperty({ price: 1 }, 'price', { writable: false })
      const decorated = Object.assign(new Set([1]), { label: 'prices' })
      const hidden = Object.defineProperty([1], 'extra', { value: 2 })
      const replays = [nonextensible, readonly, decorated, hidden].map(tripped)
      expect(replays).toEqual([uncloned, uncloned, uncloned, uncloned])
    })

    it('keeps a value of as many objects as the snapshot limit', { meta: { steps: 311243, stepsReason: 'the limit is a count of objects, so only a value holding the limit of them shows the limit itself is kept' } }, () => {
      const value = Array.from({ length: snapshotLimit - 1 }, () => ({}))
      expect(snapshotOf(value)).toEqual(value)
    })

    it('marks a proxy uncloned, never running its traps', { meta: { steps: 12 } }, () => {
      const read: string[] = []
      // oxlint-disable-next-line no-sequences -- the trap notes its run and answers as before.
      const watched = new Proxy({ n: 1 }, { ownKeys: (target): (string | symbol)[] => (read.push('keys'), Reflect.ownKeys(target)) })
      expect([snapshotOf(watched), read]).toEqual([uncloned, []])
    })

    it('marks a value of more objects than the snapshot limit uncloned', { meta: { steps: 311264, stepsReason: 'the limit is a count of objects, so only a value holding one past it shows the snapshot gives up there' } }, () => {
      expect(snapshotOf(Array.from({ length: snapshotLimit }, () => ({})))).toBe(uncloned)
    })

    it('reads changed fields even when their object passed a previous brand check', { meta: { steps: 238 } }, () => {
      const { snapshotOf: take } = snapshotterOf(new WeakSet())
      const item = { n: 1 }
      expect(take(item)).toEqual({ n: 1 })

      item.n = 2
      expect(take(item)).toEqual({ n: 2 })

      let reads = 0
      Object.defineProperty(item, 'n', { get: () => ++reads })
      expect([take(item), reads]).toEqual([uncloned, 0])
    })

    it('refuses crypto keys whose prototype and data fields look plain', { meta: { steps: 262 } }, async () => {
      const { snapshotOf: take } = snapshotterOf(new WeakSet())
      const secret = generateKeySync('hmac', { length: 128 })
      const cryptoKey = await webcrypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, true, ['sign'])
      const keys = [secret, cryptoKey].map((key) => Object.assign(Object.setPrototypeOf(key, Object.prototype), { plain: true }))

      expect(keys.map(take)).toEqual([uncloned, uncloned])
      expect(keys.map(take)).toEqual([uncloned, uncloned])
    })

    it('marks a proxy whose trap throws uncloned rather than throwing', { meta: { steps: 12 } }, () => {
      const hostile = new Proxy(
        {},
        {
          getPrototypeOf: (): object => {
            throw new Error('trap')
          },
        },
      )
      expect(snapshotOf(hostile)).toBe(uncloned)
    })

    it('marks a callback uncloned', { meta: { steps: 84 } }, () => {
      expect(snapshotOf({ f: () => 1 })).toBe(uncloned)
    })

    it('marks an object with an accessor uncloned, never running it', { meta: { steps: 78 } }, () => {
      let reads = 0
      const value = {
        get n(): number {
          reads += 1
          return reads
        },
      }
      expect([snapshotOf(value), reads]).toEqual([uncloned, 0])
    })
  },
)

describe('encodedOf', () => {
  it('encodes an uncloned value from the native module loader', { meta: { steps: 4 } }, () => {
    const nativeCapture: typeof import('./capture.operations.ts') = createRequire(import.meta.url)('./capture.operations.ts')
    const encoded = encodedOf([1, nativeCapture.snapshotOf(() => 1)])
    expect(encoded).toBe('[1,{"$crush":"uncloned"}]')
  })

  it('keeps an argument list whose one argument was uncloned, marking only that one', { meta: { steps: 15 } }, () => {
    expect(decodedOf(encodedOf([1, uncloned]))).toEqual([1, uncloned])
  })

  it('keeps an uncloned result as uncloned', { meta: { steps: 8 } }, () => {
    expect(decodedOf(encodedOf(uncloned))).toBe(uncloned)
  })
})

describe('framePattern', () => {
  it('matches a frame with a function name and one without, capturing the path and line', { meta: { steps: 0 } }, () => {
    expect(['    at f (/r/a.ts:4:11)', '    at /r/a.ts:5:2'].map((line) => framePattern.exec(line)?.slice(1))).toEqual([
      ['/r/a.ts', '4'],
      ['/r/a.ts', '5'],
    ])
  })
})

describe('fileUrlPattern', () => {
  it('matches the file scheme at the start of a path and nowhere else', { meta: { steps: 0 } }, () => {
    expect(['file:///r/a.ts', '/r/file://a.ts'].map((path) => fileUrlPattern.test(path))).toEqual([true, false])
  })
})

describe('throwLocationOf', () => {
  it('names the line of a throw as a number', { meta: { steps: 7 } }, () => {
    expect(throwLocationOf({ stack: 'Error: x\n    at f (/r/src/a.ts:4:11)', root: '/r' })).toEqual({ file: 'src/a.ts', line: 4 })
  })

  it('passes over a frame inside a dependency, naming no place for a throw only a dependency holds', { meta: { steps: 7 } }, () => {
    expect(throwLocationOf({ stack: 'Error: x\n    at f (/r/node_modules/d/a.ts:4:11)', root: '/r' })).toBe(null)
  })
})

describe('throwSiteOf', () => {
  it("names a throw's first frame under the root and outside its dependencies", { meta: { steps: 13 } }, () => {
    const stack = ['Error: x', '    at dep (/r/node_modules/d/i.js:1:1)', '    at f (file:///r/src/a.ts:4:11)', '    at /r/src/b.ts:9:1'].join('\n')
    expect(throwSiteOf({ stack, root: '/r' })).toBe('src/a.ts:4')
  })

  it('names none for a throw with no frame under the root', { meta: { steps: 6 } }, () => {
    expect(throwSiteOf({ stack: 'Error: x\n    at /elsewhere/a.ts:1:1', root: '/r' })).toBe(null)
  })
})
