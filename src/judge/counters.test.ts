// oxlint-disable typescript/no-unsafe-assignment, typescript/no-unsafe-member-access -- this file handles values the code under test makes, passes or throws, which no static type names
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vite-plus/test'
import { uncloned } from '../capture/capture.operations.ts'
import { callLimit, classSourcePattern, clearedCalls, countedOn, countersOf, pathLimit, setObservations, state, stateOf } from './counters.ts'
import { safe } from '../utils/safe.ts'

const point = 0

// Counters over a fresh state of their own, recording for one test's baseline or with the point forced, so no test reads or writes the state crush's runner judges with.
const countersFor = (forced: boolean | 'once' | null): ReturnType<typeof countersOf> & { own: ReturnType<typeof stateOf> } => {
  const own = stateOf()
  own.current = forced === null ? 'counters-test' : ''
  if (forced !== null) own.forced.set(point, forced)
  return { own, ...countersOf(own) }
}

describe('countersOf', () => {
  it('records a returning test at the same site after its observations are cleared', { meta: { steps: 0 } }, () => {
    const { own, __t, __s } = countersFor(null)
    __t(point, true)
    __s(point)
    setObservations(own)
    expect([own.hits.size, own.reach.size]).toEqual([0, 0])

    __t(point, true)
    __s(point)

    const visitors = new Set([own.current])
    expect([own.hits.get(point * 2 + 1), own.reach.get(point)]).toEqual([visitors, visitors])
  })

  it('credits a site to each visiting test and counts every fork pass', { meta: { steps: 0 } }, () => {
    const { own, __t, __s } = countersFor(null)
    const first = own.current
    for (const test of [first, first, 'another-test', first]) {
      own.current = test
      __t(point, true)
      __s(point)
    }

    const visitors = new Set([first, 'another-test'])
    expect(own.hits.get(point * 2 + 1)).toEqual(visitors)
    expect(own.reach.get(point)).toEqual(visitors)
    expect(own.passes.get(point * 2 + 1)).toBe(4)
  })

  it('records onto the state it is given, leaving the live state untouched', { meta: { steps: 0 } }, () => {
    // Arrange
    const { __m, __e, __t } = countersFor(null)
    const before = [state.loaded.has('src/a.ts'), state.entered.has(point), state.hits.has(point * 2 + 1)]

    // Act
    __m('src/a.ts')
    __e(point)
    __t(point, true)

    // Assert
    expect([state.loaded.has('src/a.ts'), state.entered.has(point), state.hits.has(point * 2 + 1)]).toEqual(before)
  })
})

describe('countedOn', () => {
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

  it('keeps no call capture would record while a plugin call runs, turning capture back on after', { meta: { steps: 0 } }, () => {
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

describe('__w', () => {
  it('stops weighing a replacement once the current test is noted infected by it, since a second note changes nothing', { meta: { steps: 0 } }, () => {
    // Arrange
    let weighings = 0
    const replacements = (): unknown[] => {
      weighings += 1
      return [2]
    }
    const { __w } = countersFor(null)

    // Act
    __w([point], replacements, 1)
    __w([point], replacements, 1)

    // Assert
    expect(weighings).toBe(1)
  })
})

describe('__h', () => {
  it('notes a conversion that changed its argument, never one that gave it back', { meta: { steps: 0 } }, () => {
    const state = stateOf()
    const { __h } = countersOf(state)
    const values = [__h(1, Number, '5'), __h(2, Number, 5), __h(3, String, 'a')]
    expect({ values, weighed: [...state.weighed], infected: [...state.infected.keys()] }).toEqual({ values: [5, 5, 'a'], weighed: [1, 2, 3], infected: [1] })
  })

  it("notes a function of the project's own under a built-in name, even after the built-in one gave its argument back", { meta: { steps: 0 } }, () => {
    const state = stateOf()
    const { __h } = countersOf(state)
    const values = [__h(1, Number, 5), __h(1, (given) => Number(given) + 1, 2)]
    expect({ values, infected: [...state.infected.keys()] }).toEqual({ values: [5, 3], infected: [1] })
  })

  it('notes a conversion that throws, which dropping it would not', { meta: { steps: 0 } }, () => {
    const state = stateOf()
    expect(() => countersOf(state).__h(1, Number, Symbol('given'))).toThrow(TypeError)
    expect([...state.infected.keys()]).toEqual([1])
  })
})

describe('__o', () => {
  it('closes an iterator let through once after its first item, never asking for a second', { meta: { steps: 0 } }, () => {
    const queue = [1, 2, 3]
    const take = function* (): Generator<number | undefined> {
      while (queue.length) yield queue.shift()
    }
    const seen = [...countersFor('once').__o(point, take())]
    expect({ seen, queue }).toEqual({ seen: [1], queue: [2, 3] })
  })

  it('does not credit an iterator yield as a repeat', { meta: { steps: 0 } }, () => {
    const one = function* (): Generator<number> {
      yield 1
    }
    const { own, __o } = countersFor(null)
    expect([[...__o(point, one())], own.repeats.has(point)]).toEqual([[1], false])
  })

  it('notes no repeat for an array of one item', { meta: { steps: 0 } }, () => {
    const { own, __o } = countersFor(null)
    expect([[...__o(point, [1])], own.repeats.has(point)]).toEqual([[1], false])
  })
})

describe('__i', () => {
  it('does not infer a repeat from an inherited second key', { meta: { steps: 0 } }, () => {
    const object = Object.create({ a: 1 }, { b: { value: 2, enumerable: true } })
    const { own, __i } = countersFor(null)
    expect([__i(point, object), own.repeats.has(point)]).toEqual([object, false])
  })

  it('notes no repeat for an object of one key', { meta: { steps: 0 } }, () => {
    const { own, __i } = countersFor(null)
    expect([__i(point, { a: 1 }), own.repeats.has(point)]).toEqual([{ a: 1 }, false])
  })
})

describe('__r', () => {
  it('credits a second entry only when nothing is forced', { meta: { steps: 0 } }, () => {
    const { own, __r } = countersFor(null)
    __r(point, 1)
    own.site = 0
    __r(point, 2)
    own.site = -1
    own.forced.set(point, 'once')
    __r(point, 2)
    expect(own.repeats.has(point)).toBe(false)
    own.forced.clear()
    __r(point, 2)
    expect(own.repeats.get(point)).toEqual(new Set([own.current]))
  })
})

describe('__f', () => {
  it('never runs a callback forced to an answer, as the removal leaves no body to run', { meta: { steps: 0 } }, () => {
    const seen: number[] = []
    const answers = [1, -1].map(countersFor(true).__f(point, (item) => seen.push(Number(item)) > 5))
    expect({ answers, seen }).toEqual({ answers: [true, true], seen: [] })
  })

  it('answers what its callback returns when nothing forces it', { meta: { steps: 0 } }, () => {
    expect([1, -1].map(countersFor(null).__f(point, (item) => Number(item) > 0))).toEqual([true, false])
  })
})

describe('__e', () => {
  it('marks a unit as entered', { meta: { steps: 0 } }, () => {
    const { own, __e } = countersFor(null)
    __e(point)
    expect(own.entered.has(point)).toBe(true)
  })
})

// Counters over a fresh state of their own whose baseline captures each export's calls.
const capturingFor = (): ReturnType<typeof countersOf> & { own: ReturnType<typeof stateOf> } => {
  const own = stateOf()
  own.current = 'counters-test'
  own.isCapturing = true
  return { own, ...countersOf(own) }
}

describe('__x', () => {
  it('hands back the plain function outside a capturing pass', { meta: { steps: 0 } }, () => {
    const { own, __x } = capturingFor()
    own.isCapturing = false
    const plain = (n: number): number => n
    expect(__x('a.ts#f', plain)).toBe(plain)
  })

  it('keeps the name and length of the function it wraps', { meta: { steps: 0 } }, () => {
    const add = (a: number, b: number): number => a + b
    const wrapped = capturingFor().__x('a.ts#add', add)
    expect([wrapped.name, wrapped.length]).toEqual(['add', 2])
  })

  it('leaves a callable that exposes its own identity unchanged', { meta: { steps: 0 } }, () => {
    const fn = (): number => 1
    const context = Object.assign(fn, { Provider: fn })
    const wrapped = capturingFor().__x('a.ts#context', context)
    expect(wrapped.Provider).toBe(wrapped)
  })

  it('keeps a call as its baseline made it: its place, test, parent, depth, arguments as they were, result and path', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x, __t } = capturingFor()
    const wrapped = __x('a.ts#f', (item: { n: number }): number => (__t(point, item.n > 0) ? item.n++ : 0))

    // Act
    wrapped({ n: 1 })

    // Assert
    const kept = { id: 0, exportKey: 'a.ts#f', test: 'counters-test', parent: null, depth: 0, args: [{ n: 1 }], outcome: 'returned', result: 1, stack: '', path: [[1, point * 2 + 1, 1]], isPathCut: false }
    expect(own.calls).toEqual([kept])
  })

  it('keeps a path in the order its sides were taken, counting each run of passes', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x, __t } = capturingFor()
    const wrapped = __x('a.ts#f', (n: number): void => {
      for (let at = 0; __t(point, at < n); at++) __t(1, at === 0)
    })

    // Act
    wrapped(2)

    // Assert
    expect(own.calls.map(({ path }) => path)).toEqual([
      [
        [1, point * 2 + 1, 1],
        [2, 3, 1],
        [3, point * 2 + 1, 1],
        [4, 2, 1],
        [5, point * 2, 1],
      ],
    ])
  })

  it('counts a side taken several times running as one step of many passes', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x, __t } = capturingFor()
    const wrapped = __x('a.ts#f', (n: number): void => {
      for (let at = 0; at < n; at++) __t(point, true)
    })

    // Act
    wrapped(3)

    // Assert
    expect(own.calls.map(({ path }) => path)).toEqual([[[1, point * 2 + 1, 3]]])
  })

  it('cuts a path at its step limit, marking it cut', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x, __t } = capturingFor()
    const wrapped = __x('a.ts#f', (): void => {
      for (let at = 0; at <= pathLimit; at++) __t(point, at % 2 === 0)
    })

    // Act
    wrapped()

    // Assert
    expect(own.calls.map(({ path, isPathCut }) => [path.length, isPathCut])).toEqual([[pathLimit, true]])
  })

  it('gives a side to the innermost kept call that took it, numbering the steps of all calls in one sequence, and links a nested call to the call it ran inside', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x, __t } = capturingFor()
    const inner = __x('a.ts#inner', (): unknown => __t(1, true))
    const outer = __x('a.ts#outer', (): unknown => [__t(point, true), inner(), __t(point, false)])

    // Act
    outer()

    // Assert
    expect(own.calls.map(({ id, exportKey, parent, depth, path }) => [id, exportKey, parent, depth, path])).toEqual([
      [
        0,
        'a.ts#outer',
        null,
        0,
        [
          [1, point * 2 + 1, 1],
          [3, point * 2, 1],
        ],
      ],
      [1, 'a.ts#inner', 0, 1, [[2, 3, 1]]],
    ])
  })

  it('gives the side of a call past its limit to the nearest kept call it ran inside', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x, __t } = capturingFor()
    const inner = __x('a.ts#inner', (): unknown => __t(point, true))
    for (let at = 0; at < callLimit; at++) inner()
    const outer = __x('a.ts#outer', (): unknown => inner())

    // Act
    outer()

    // Assert
    expect(own.calls.at(-1)?.path).toEqual([[callLimit + 1, point * 2 + 1, 1]])
  })

  it('steps no path with a side its call left running after it returned', { meta: { steps: 0 } }, async () => {
    // Arrange
    const { own, __x, __t } = capturingFor()
    // oxlint-disable-next-line typescript/no-invalid-void-type -- the promise carries no value.
    const later = Promise.withResolvers<void>()
    const wrapped = __x('a.ts#f', (): void => {
      queueMicrotask(() => {
        __t(point, true)
        later.resolve()
      })
    })

    // Another call left running keeps a call open, so sides still look up their context.
    const pending = __x('a.ts#p', (): Promise<void> => new Promise(() => undefined))
    void pending()

    // Act
    wrapped()
    await later.promise

    // Assert
    expect(own.calls.map(({ path }) => path)).toEqual([[], []])
  })

  it("starts the next file's capture from nothing, a call the last file left running settling there unseen", { meta: { steps: 0 } }, async () => {
    // Arrange
    const { own, __x } = capturingFor()
    const later = Promise.withResolvers<number>()
    const wrapped = __x('a.ts#h', (): Promise<number> => later.promise)
    void wrapped()

    // Act
    clearedCalls(own)
    later.resolve(1)
    await later.promise

    // Assert
    expect([own.calls, own.counts.size, own.sequence, own.open]).toEqual([[], 0, 0, 0])
  })

  it('keeps no call made while a point is forced, which is no baseline', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    own.forced.set(point, true)
    const wrapped = __x('a.ts#f', (n: number): number => n)

    // Act
    wrapped(1)

    // Assert
    expect(own.calls).toEqual([])
  })

  it("keeps a test's 64th call of an export", { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const wrapped = __x('a.ts#f', (n: number): number => n)

    // Act
    for (let n = 0; n < 64; n++) wrapped(n)

    // Assert
    expect(own.calls.at(-1)?.args).toEqual([63])
  })

  it("keeps no test's 65th call of an export", { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const wrapped = __x('a.ts#f', (n: number): number => n)

    // Act
    for (let n = 0; n < 65; n++) wrapped(n)

    // Assert
    expect(own.calls.at(-1)?.args).toEqual([63])
  })

  it("keeps a later test's calls of an export an earlier test called to its limit", { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const wrapped = __x('a.ts#f', (n: number): number => n)
    for (let n = 0; n < 64; n++) wrapped(n)

    // Act
    own.current = 'counters-test-2'
    wrapped(100)

    // Assert
    expect(own.calls.at(-1)?.args).toEqual([100])
  })

  it('marks only the argument no snapshot can hold uncloned, keeping the rest', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const wrapped = __x('a.ts#g', (n: number, callback: () => number): number => n + callback())

    // Act
    wrapped(1, () => 1)

    // Assert
    expect(own.calls.map(({ args, result }) => [args, result])).toEqual([[[1, uncloned], 2]])
  })

  it('keeps what an async call resolved to and the sides it took after an await', { meta: { steps: 0 } }, async () => {
    // Arrange
    const { own, __x, __t } = capturingFor()
    const wrapped = __x('a.ts#h', async (n: number): Promise<number> => {
      await Promise.resolve()
      return __t(point, n > 0) ? n : 0
    })

    // Act
    await wrapped(2)

    // Assert
    expect(own.calls.map(({ outcome, result, path }) => [outcome, result, path])).toEqual([['returned', 2, [[1, point * 2 + 1, 1]]]])
  })

  it('keeps what an async call rejected with', { meta: { steps: 0 } }, async () => {
    // Arrange
    const { own, __x } = capturingFor()
    const wrapped = __x('a.ts#h', async (): Promise<number> => Promise.reject(new RangeError('late')))

    // Act
    await wrapped().catch(() => 0)

    // Assert
    expect(own.calls.map(({ outcome, result }) => [outcome, result])).toEqual([['threw', { name: 'RangeError', message: 'late' }]])
  })

  it('hands back the very promise the call returned, with what it carries', { meta: { steps: 0 } }, () => {
    // Arrange
    const { __x } = capturingFor()
    const promise = Object.assign(Promise.resolve(1), { cancel: (): string => 'cancelled' })
    const wrapped = __x('a.ts#h', (): typeof promise => promise)

    // Act
    const handed = wrapped()

    // Assert
    expect([handed === promise, handed.cancel()]).toEqual([true, 'cancelled'])
  })

  it('keeps what an async call resolved to as it was when it settled, whatever the test changes after', { meta: { steps: 0 } }, async () => {
    // Arrange
    const { own, __x } = capturingFor()
    const wrapped = __x('a.ts#h', async (): Promise<{ n: number }> => ({ n: 1 }))

    // Act
    const result = await wrapped()
    result.n = 99

    // Assert
    expect(own.calls.map(({ result: kept }) => kept)).toEqual([{ n: 1 }])
  })

  it('keeps a call whose promise never settles in the baseline as promised', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const wrapped = __x('a.ts#h', (): Promise<number> => new Promise(() => undefined))

    // Act
    void wrapped()

    // Assert
    expect(own.calls.map(({ outcome, result }) => [outcome, result])).toEqual([['promised', uncloned]])
  })

  it('keeps what a call threw by its name, message and stack, throwing it on', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const refusal = new TypeError('refused')
    const wrapped = __x('a.ts#k', (): never => {
      throw refusal
    })

    // Act & Assert
    expect(() => wrapped()).toThrow(refusal)
    expect(own.calls.map(({ outcome, result, stack }) => [outcome, result, stack])).toEqual([['threw', { name: 'TypeError', message: 'refused' }, refusal.stack]])
  })

  it('keeps the stack of an Error from another realm a call threw', { meta: { steps: 1 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const foreign: unknown = runInNewContext("new Error('elsewhere')")
    const thrower = __x('a.ts#r', (): never => {
      throw foreign
    })

    // Act
    safe(() => thrower())

    // Assert
    expect(own.calls.map(({ stack }) => stack)).toEqual([Object(foreign).stack])
  })

  it('throws on the very value a call threw when reading that error throws, keeping it uncloned', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const hostile = Object.defineProperty(new Error('hostile'), 'name', {
      get: (): never => {
        throw new Error('getter')
      },
    })
    const wrapped = __x('a.ts#k', (): never => {
      throw hostile
    })

    // Act & Assert
    expect(() => wrapped()).toThrow(hostile)
    expect(own.calls.map(({ outcome, result, stack }) => [outcome, result, stack])).toEqual([['threw', uncloned, '']])
  })

  it('hands back a function whose prototype cannot be read, rather than failing as its module loads', { meta: { steps: 0 } }, () => {
    const { __x } = capturingFor()
    const fn = (): number => 1
    const hostile = new Proxy(fn, {
      getPrototypeOf: (): never => {
        throw new Error('trap')
      },
    })
    expect(__x('a.ts#f', hostile)).toBe(hostile)
  })

  it('keeps a thrown value that is no Error as the value it was', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const wrapped = __x('a.ts#k', (): never => {
      throw { code: 7 }
    })

    // Act & Assert
    expect(() => wrapped()).toThrow(expect.objectContaining({ code: 7 }))
    expect(own.calls.map(({ result }) => result)).toEqual([{ code: 7 }])
  })

  it('keeps a call of a declared function whose body runs through the capture, with the arguments it was called with', { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __b, __t } = capturingFor()
    const declared = function (n: number): number {
      // oxlint-disable-next-line prefer-rest-params -- the capture is handed `arguments`, as crush writes it.
      return __b('a.ts#declared', arguments, () => (__t(point, n > 0) ? n : 0))
    }

    // Act
    const answer = declared(2)

    // Assert
    expect([answer, own.calls.map(({ exportKey, args, result, path }) => [exportKey, args, result, path])]).toEqual([2, [['a.ts#declared', [2], 2, [[1, point * 2 + 1, 1]]]]])
  })

  it('settles a captured async declaration in the same turn as the unwrapped one, so later handlers run in the same order', { meta: { steps: 0 } }, async () => {
    // Arrange
    const { __b } = capturingFor()
    const log: string[] = []
    // The instrumented form of an async declaration, its own `async` dropped and its body an async arrow.
    const captured = function (): Promise<number> {
      return __b('a.ts#f', [], async () => 1)
    }
    const plain = async (): Promise<number> => 1

    // Act
    const runs = [captured().then(() => log.push('captured')), plain().then(() => log.push('plain')), Promise.resolve().then(() => log.push('tick'))]
    await Promise.all(runs)

    // Assert
    expect(log).toEqual(['captured', 'plain', 'tick'])
  })

  it("keeps a generator's call by its arguments alone, its path cut, since its body runs after the call returns", { meta: { steps: 0 } }, () => {
    // Arrange
    const { own, __x } = capturingFor()
    const counting = function* (to: number): Generator<number> {
      yield to
    }

    // Act
    const values = [...__x('a.ts#counting', counting)(3)]

    // Assert
    expect({ values, calls: own.calls.map(({ args, outcome, isPathCut }) => ({ args, outcome, isPathCut })) }).toEqual({ values: [3], calls: [{ args: [3], outcome: 'returned', isPathCut: true }] })
  })

  it("still runs a generator's finally when its caller returns early, as the generator alone would", { meta: { steps: 0 } }, () => {
    // Arrange
    const { __x } = capturingFor()
    const cleaned: string[] = []
    const counting = function* (): Generator<number> {
      try {
        yield 1
        yield 2
      } finally {
        cleaned.push('done')
      }
    }

    // Act
    const iterator = __x('a.ts#counting', counting)()
    iterator.next()
    iterator.return(undefined)

    // Assert
    expect(cleaned).toEqual(['done'])
  })

  it('keeps an async generator call by its arguments too', { meta: { steps: 0 } }, async () => {
    // Arrange
    const { own, __x } = capturingFor()
    const counting = async function* (to: number): AsyncGenerator<number> {
      yield to
    }

    // Act
    const values: number[] = []
    for await (const value of __x('a.ts#counting', counting)(2)) values.push(value)

    // Assert
    expect({ values, args: own.calls.map(({ args }) => args) }).toEqual({ values: [2], args: [[2]] })
  })

  it('hands back a class unproxied, so its private statics still read through `this`', { meta: { steps: 0 } }, () => {
    const { __x } = capturingFor()
    // oxlint-disable-next-line typescript/no-extraneous-class -- the case is about a class's private statics.
    const Counter = class {
      static #count = 1
      static read(): number {
        return this.#count
      }
    }
    expect(__x('a.ts#Counter', Counter).read()).toBe(1)
  })

  it('runs a declared body plainly outside a capturing pass', { meta: { steps: 0 } }, () => {
    const { own, __b } = capturingFor()
    own.isCapturing = false
    expect([__b('a.ts#f', [], () => 3), own.calls]).toEqual([3, []])
  })

  it('constructs through a wrapped function called with new', { meta: { steps: 0 } }, () => {
    const { __x } = capturingFor()
    const Made = __x('a.ts#Made', function (this: { n: number }, n: number) {
      this.n = n
    })
    expect(Reflect.construct(Made, [2])).toEqual({ n: 2 })
  })
})

describe('classSourcePattern', () => {
  it('matches the source of a class and no function whose name starts with class', { meta: { steps: 0 } }, () => {
    expect([classSourcePattern.test('class A {}'), classSourcePattern.test('classify() {}')]).toEqual([true, false])
  })
})

describe('__m', () => {
  it('marks a source as loaded by the test file running', { meta: { steps: 0 } }, () => {
    const { own, __m } = countersFor(null)
    __m('src/a.ts')
    expect(own.loaded.has('src/a.ts')).toBe(true)
  })
})
