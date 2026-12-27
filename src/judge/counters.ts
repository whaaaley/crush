// oxlint-disable typescript/no-unsafe-assignment, typescript/no-unsafe-return -- this file handles values the code under test makes, passes or throws, which no static type names
import { AsyncLocalStorage } from 'node:async_hooks'
import { snapshotterOf, uncloned } from '../capture/capture.operations.ts'
import type { callOutcomes } from '../crush.tables.ts'
import { CrushError } from '../utils/errors.ts'
import { type Safe, safe } from '../utils/safe.ts'

// What every instrumented file shares through this one module: the sides the current case takes, the point or site forced now, and the step limit.
// A point in `forced` returns its forced value, and a non-empty `current` names the case whose sides are being recorded.
// The id code running while a test file's modules load records under, before any test runs.
export const loadId = 'crush:load'

type CounterState = {
  forced: Map<number, boolean | 'once'>
  site: number
  current: string
  steps: number
  ticks: number
  limit: number
  isLimitHit: boolean
  lastHit: string[]
  lastReach: string[]
  hits: Map<number, Set<string>>
  passes: Map<number, number>
  reach: Map<number, Set<string>>
  repeats: Map<number, Set<string>>
  loaded: Set<string>
  outside: Set<string>
  entered: Set<number>
  entries: Map<number, Set<string>>
  weighed: Set<number>
  infected: Map<number, Set<string>>
  isCapturing: boolean
  calls: Call[]
  counts: Map<string, number>
  open: number
  sequence: number
  epoch: number
  frames: AsyncLocalStorage<Live[]>
  metadataReaders: Set<string>
  // The test files whose justifications a site's own reruns read, which run under no current test.
  metadataEntered: Set<string>
  // Whether crush or Vitest reads the tasks' metadata, whose reads are no test's.
  isUnread: boolean
}

type Counters = {
  __t: (index: number, value: unknown) => unknown
  __n: (index: number) => boolean | undefined
  __l: (index: number, pass: number) => boolean
  __r: (index: number, entered: number) => boolean
  __s: (index: number) => boolean
  __w: (indices: number[], replacements: () => unknown[], value: unknown) => unknown
  __h: (index: number, convert: (given: unknown) => unknown, given: unknown) => unknown
  __c: (index: number, discriminant: unknown, test: unknown) => unknown
  __d: (index: number, discriminant: unknown) => unknown
  __o: (index: number, iterable: Iterable<unknown>) => Iterable<unknown>
  __i: (index: number, object: unknown) => unknown
  __v: (index: number, value: unknown) => unknown
  __q: (index: number, object: unknown) => unknown
  __f: (index: number, callback: (...args: unknown[]) => unknown) => (this: unknown, ...args: unknown[]) => unknown
  __u: (path: string) => void
  __m: (path: string) => void
  __e: (index: number) => void
  __x: <T>(key: string, value: T) => T
  __b: <R>(key: string, args: ArrayLike<unknown>, run: () => R) => R
}

// One call of an export in a baseline, in the order the calls began, `id` its place in that order: the test that made it, the kept call it ran inside and how many it ran under, each argument as it was, how it ended and with what, a thrown Error's stack, and the fork sides it took itself.
// A step is `[sequence, key, passes]`: its number in the file's one sequence of steps, a side's key as `hits` keys it, and how many times running it was taken there; a call past its limit is cut there.
// A side taken inside a kept call belongs to that call alone, so an enclosing call's whole path is its own steps merged with its descendants' by sequence.
// A promise is `promised` until it settles inside the baseline, then holds what it resolved to or rejected with.
export type Call = {
  id: number
  exportKey: string
  test: string
  parent: number | null
  depth: number
  args: unknown[]
  outcome: (typeof callOutcomes)[number]
  result: unknown
  stack: string
  path: [number, number, number][]
  isPathCut: boolean
}

// A kept call still running, which every side taken in its async context steps along until it settles.
type Live = { call: Call; isSettled: boolean; epoch: number }

export const stateOf = (): CounterState => ({
  // A point forced to `once` is a loop let through for one pass only, the removal of its repeat side.
  forced: new Map<number, boolean | 'once'>(),
  site: -1,
  // Code that runs while a test file loads its modules records under `loadId`, which judging credits to every passing test of that file.
  current: loadId,
  steps: 0,
  ticks: 0,
  limit: 0,
  // Whether a run passed its limit, which a hook runner that returns only its first error can hide.
  isLimitHit: false,
  // The latest test at each fork side or site, cleared when its recorded observations are cleared or replaced.
  lastHit: [],
  lastReach: [],
  // A fork side is keyed by its point doubled, plus one for the true side.
  hits: new Map<number, Set<string>>(),
  // How many times the baseline runs passed through each fork side, by the same key.
  passes: new Map<number, number>(),
  reach: new Map<number, Set<string>>(),
  // The tests that ran a loop a second time in one entry, or got an item from an iterator, the only ones a loop let through once can tell apart.
  repeats: new Map<number, Set<string>>(),
  // The sources a test file's run loaded, which every verdict from that file rests on.
  loaded: new Set<string>(),
  // The project files a test file's run loaded that crush leaves uninstrumented, where no step counts.
  outside: new Set<string>(),
  // The units a test file's run entered, in the order first entered, which its verdicts rest on.
  entered: new Set<number>(),
  // The tests that entered each unit, by the test running when it was entered, which show a function called though it returned before any site in it.
  entries: new Map<number, Set<string>>(),
  weighed: new Set<number>(),
  infected: new Map<number, Set<string>>(),
  // Whether exports wrap themselves to keep their calls, which the runner turns on for its judging passes before any module loads; only a recording baseline keeps one.
  isCapturing: false,
  // Every call the baselines kept, in the order they began.
  calls: [],
  // How many calls each test kept of each export, by test and export key.
  counts: new Map<string, number>(),
  // How many kept calls are still running, so a side taken while none is skips the async context lookup.
  open: 0,
  // The number of the last step any kept call took, shared by every call of the file so steps order across calls.
  sequence: 0,
  // Which file's capture is current, so a call an earlier file left running settles without touching this one's count.
  epoch: 0,
  // The kept calls each side's async context runs under, outermost first.
  frames: new AsyncLocalStorage<Live[]>(),
  // The tests and suite hooks running when a field of a literal justification was read, whose verdicts then rest on its text.
  metadataReaders: new Set<string>(),
  metadataEntered: new Set<string>(),
  isUnread: false,
})

// The prototypes every generator and async generator function shares, which tell a generator apart from a plain function.
const generatorPrototypes: ReadonlySet<unknown> = new Set([Object.getPrototypeOf(function* () {}), Object.getPrototypeOf(async function* () {})])

// Matches the source of a class, which starts with the `class` keyword.
export const classSourcePattern = /^class\b/

// The most calls one test keeps of one export, so a test calling it in a hot loop keeps a sample while every other test keeps its own.
export const callLimit = 64

// The most steps one call's path keeps, so a call looping over changing sides keeps a bounded prefix.
export const pathLimit = 1024

// What a throw leaves of itself: an Error's name and message, or any other value as it was.
// Reading an error can run a getter that throws, which leaves it uncloned rather than replacing the throw the call made.
const thrownOf = (thrown: unknown, snapshotOf: (value: unknown) => unknown): unknown => {
  if (!(thrown instanceof Error)) return snapshotOf(thrown)
  const { data, error } = safe(() => ({ name: String(thrown.name), message: String(thrown.message) }))
  return error ? uncloned : data
}

const stackOf = (thrown: unknown): string => {
  if (!Error.isError(thrown)) return ''
  const { data, error } = safe(() => String(thrown.stack ?? ''))
  return error ? '' : data
}

// Whether a function is one a proxy must not stand in for: a class, which reads its private members through `this`, which a proxy would be.
// A callable exposing its own identity is left alone, as is one whose descriptors cannot be read.
const isUnproxied = (fn: object): boolean => {
  const { data, error } = safe(() => classSourcePattern.test(Function.prototype.toString.call(fn)) || Reflect.ownKeys(fn).some((key) => Reflect.getOwnPropertyDescriptor(fn, key)?.value === fn))
  return Boolean(error) || Boolean(data)
}

// Whether a function is a generator, whose call returns before its body runs.
const isGenerator = (fn: object): boolean => generatorPrototypes.has(Object.getPrototypeOf(fn))

// A side taken again with no step of any call between counts as one more pass of the step before.
const stepped = (state: CounterState, call: Call, key: number): void => {
  const last = call.path.at(-1)
  if (last && last[1] === key && last[0] === state.sequence) last[2] += 1
  else if (call.path.length < pathLimit) call.path.push([++state.sequence, key, 1])
  else call.isPathCut = true
}

// The innermost kept call still running in a side's async context, which the side belongs to.
const innermostOf = (lives: readonly Live[]): Live | undefined => lives.findLast(({ isSettled }) => !isSettled)

export const stepLimitFactor = 10
export const stepLimitFloor = 1000

// A rerun may make ten times its baseline's steps, plus a floor for a baseline of few, before it counts as stuck.
export const stepLimitOf = (ticks: number): number => ticks * stepLimitFactor + stepLimitFloor

// Runs a call held to `limit` ticks from now, 0 for none, putting back the limit it found before its throw reaches any caller.
// This module loads uninstrumented, so nothing here ticks; a caller's instrumented catch would tick against the passed limit and throw again.
export const limitedRun = <T>(state: CounterState, limit: number, call: () => T): T => {
  const held = state.limit
  state.limit = limit ? state.ticks + limit : 0
  try {
    return call()
  } finally {
    state.limit = held
  }
}

// The id the counters credit a plugin's call to, so its sides are no test's.
const pluginId = 'crush:plugin'

// Runs a call with the counters crediting its sides to a plugin, copying the passes it made into the counts the search reads, and puts the counters back whether the call returns or throws.
// A throwing input's sides are its run's sides too, so they are counted before the throw is handed on.
// The counters are handed in, so a test runs this on counters of its own rather than the ones crush's runner judges with.
// A counted call's outcome, with how many ticks it took and whether it ran past its tick limit, which stopped it.
type Counted<T> = Safe<T, Error> & { ticks: number; isPastLimit: boolean }

// `limit` is the most ticks the call may take, as a rerun's is, 0 for none, so a call that would run past the cap stops.
export const countedOn = (counters: CounterState) => {
  return <T>(counts: Map<string, number>, call: () => T, limit: number): Counted<T> => {
    const { current, isCapturing, isLimitHit } = counters
    const started = counters.ticks
    // The counters go back however the call ends, so a judging run after it credits its own test and captures again.
    using restored = new DisposableStack()
    restored.defer(() => {
      counters.passes.clear()
      counters.current = current
      counters.isCapturing = isCapturing
      counters.isLimitHit = isLimitHit
    })
    counters.current = pluginId
    // A plugin's call is no test's, so capture keeps none of the calls it makes.
    counters.isCapturing = false
    counters.passes.clear()
    counters.isLimitHit = false
    const result = safe(() => limitedRun(counters, limit, call))
    for (const [key, passes] of counters.passes) counts.set(String(key), passes)
    return Object.assign(result, { ticks: counters.ticks - started, isPastLimit: counters.isLimitHit })
  }
}

// Starts the next test file's capture from nothing, its calls, counts, step numbers and running calls, leaving any call the last file left running to settle unseen.
export const clearedCalls = (state: CounterState): void => {
  state.calls = []
  state.counts.clear()
  state.sequence = 0
  state.open = 0
  state.epoch += 1
}

// Installs an empty set of observations for the next file, or the observations credited to its tests.
export const setObservations = (state: CounterState, hits: CounterState['hits'] = new Map(), reach: CounterState['reach'] = new Map()): void => {
  state.hits = hits
  state.reach = reach
  state.lastHit.length = 0
  state.lastReach.length = 0
}

// The type each built-in conversion gives back as it was, by the function itself, so a project's own `String` is not taken for it.
const givenBack: ReadonlyMap<unknown, string> = new Map<unknown, string>([
  [String, 'string'],
  [Number, 'number'],
])

// What a case gives its switch when it misses, which no discriminant equals.
const caseMiss = Symbol('crush:case-miss')

// How many keys a `for...in` would walk, inherited ones included, counted no further than two.
const keyCountOf = (value: unknown): number => {
  let count = 0
  for (const _key in Object(value)) if (++count > 1) break
  return count
}

const hitLimitMessage = 'crush hit limit exceeded'

// The counters instrumented code calls, recording onto the state they are given.
export const countersOf = (state: CounterState): Counters => {
  const { snapshotOf, snapshotsOf } = snapshotterOf(new WeakSet())

  // A mutant that loops forever still passes a counter every iteration, so ticks stop it.
  const tick = (): void => {
    state.ticks++
    if (!state.limit || state.ticks <= state.limit) return
    state.isLimitHit = true
    throw new CrushError(hitLimitMessage)
  }

  const isRecording = (): boolean => state.current !== '' && state.site === -1 && state.forced.size === 0

  // Once a site has a set, recording another witness only updates that set.
  const note = (recorded: Map<number, Set<string>>, key: number): void => {
    const witnesses = recorded.get(key)
    if (witnesses) witnesses.add(state.current)
    else recorded.set(key, new Set<string>().add(state.current))
  }

  const __t = (index: number, value: unknown): unknown => {
    state.steps++
    tick()
    const forced = state.forced.get(index)
    if (typeof forced === 'boolean') return forced
    if (!state.current) return value
    const key = index * 2 + (value ? 1 : 0)
    if (isRecording()) state.passes.set(key, (state.passes.get(key) ?? 0) + 1)
    const owner = state.open ? innermostOf(state.frames.getStore() ?? []) : undefined
    if (owner) stepped(state, owner.call, key)
    if (state.lastHit[key] !== state.current) {
      state.lastHit[key] = state.current
      note(state.hits, key)
    }
    return value
  }

  // A plain test forced to a value is never read, as the removal that forces it leaves no test to read, and still counts a step so a loop forced on is stopped.
  const __n = (index: number): boolean | undefined => {
    const forced = state.forced.get(index)
    if (typeof forced !== 'boolean') return undefined
    state.steps++
    tick()
    return forced
  }

  // Notes that the current test ran a loop a second time in one entry.
  const __r = (index: number, entered: number): boolean => {
    if (entered === 2 && isRecording()) state.repeats.set(index, (state.repeats.get(index) ?? new Set()).add(state.current))
    return true
  }

  // A loop forced to one pass stops before the test of any later pass of the same entry, whose passes its own counter holds.
  const __l = (index: number, pass: number): boolean => pass === 0 || state.forced.get(index) !== 'once'

  const __s = (index: number): boolean => {
    tick()
    if (state.current && state.lastReach[index] !== state.current) {
      state.lastReach[index] = state.current
      note(state.reach, index)
    }
    return index === state.site
  }

  // A replacement is weighed only while a baseline case records, noting each case where it gives another value, so a mutant only those cases tell apart reruns only them.
  const __w = (indices: number[], replacements: () => unknown[], value: unknown): unknown => {
    if (!isRecording()) return value
    // A replacement already noted for this test can note nothing more, so once every one is, weighing is skipped, which hot code pays for on every pass.
    if (indices.every((index) => state.infected.get(index)?.has(state.current))) return value
    const { data: given, error } = safe(replacements)
    for (const [place, index] of indices.entries()) {
      state.weighed.add(index)
      if (!error && Object.is(given[place], value)) continue
      state.infected.set(index, (state.infected.get(index) ?? new Set()).add(state.current))
    }

    return value
  }

  // Dropping a conversion leaves its argument, so only a call given its own type tells nothing apart; one that throws or runs a project's own function does.
  const __h = (index: number, convert: (given: unknown) => unknown, given: unknown): unknown => {
    if (isRecording()) {
      state.weighed.add(index)
      // oxlint-disable-next-line valid-typeof -- the map holds what typeof answered before.
      if (givenBack.get(convert) !== typeof given) note(state.infected, index)
    }

    return convert(given)
  }

  const __c = (index: number, discriminant: unknown, test: unknown): unknown => (__t(index, discriminant === test) ? discriminant : caseMiss)

  // A `default` written last is reached only once every case before it missed, so reaching it is its true side.
  const __d = (index: number, discriminant: unknown): unknown => (__t(index, true) ? discriminant : caseMiss)

  // A `for...of` takes its true side at its first item and its false side when there is none; forcing the true side off stops it before its first pass.
  // Let through once, it closes its iterator after the first item as a `break` would, never asking for a second, which any test that got an item can tell.
  const passed = function* (index: number, iterable: Iterable<unknown>): Generator<unknown, void, unknown> {
    let isEmpty = true
    for (const item of iterable) {
      if (isEmpty && !__t(index, true)) return
      isEmpty = false
      yield item
      if (state.forced.get(index) === 'once') return
    }

    if (isEmpty) __t(index, false)
  }

  const __o = (index: number, iterable: Iterable<unknown>): Iterable<unknown> => {
    if (!Array.isArray(iterable) || state.forced.get(index) === 'once') return passed(index, iterable)
    if (!__t(index, iterable.length > 0)) return []
    return iterable
  }

  // A `for...in` takes its true side when its object has a key, and forcing it off walks an empty object instead.
  const __i = (index: number, object: unknown): unknown => {
    const count = keyCountOf(object)
    const isFilled = count > 0
    if (!__t(index, isFilled) && isFilled) return {}
    if (state.forced.get(index) !== 'once') return object
    // oxlint-disable-next-line no-unreachable-loop -- only the first key is wanted, and the loop finds it without listing the rest.
    for (const key in Object(object)) return { __proto__: null, [key]: 0 }
    return { __proto__: null }
  }

  // A default runs only on a missing value, and forcing that side off leaves it missing.
  const __v = (index: number, value: unknown): unknown => (__t(index, true) ? value : undefined)

  // An optional chain's true side is its object missing; forcing it off reads the object as a plain `.` would.
  const __q = (index: number, object: unknown): unknown => {
    if (__t(index, object == null)) return undefined
    if (object == null) throw new TypeError(`Cannot read properties of ${String(object)}`)
    return object
  }

  // A deciding callback with a braced body decides by what it returns, and forced to an answer never runs, as the removal that forces it leaves no body to run.
  const __f = (index: number, callback: (...args: unknown[]) => unknown): ((this: unknown, ...args: unknown[]) => unknown) => {
    return function (this: unknown, ...args: unknown[]): unknown {
      return __n(index) ?? __t(index, Reflect.apply(callback, this, args))
    }
  }

  // Marks a project file loaded that crush leaves uninstrumented, as each such module does when it first runs.
  const __u = (path: string): void => {
    state.outside.add(path)
  }

  // Marks a source loaded, as each instrumented module does when it first runs.
  const __m = (path: string): void => {
    state.loaded.add(path)
  }

  // Marks a unit entered, as each function of a planned source or test file does whenever it is called.
  const __e = (index: number): void => {
    state.entered.add(index)
    if (state.current) state.entries.set(index, (state.entries.get(index) ?? new Set()).add(state.current))
  }

  // Starts keeping one baseline call of an export, or null where none is kept: outside a recording baseline, or once its test kept its limit of that export.
  // A rerun is no recording baseline, so its call pays only that check before it runs, its arguments never copied.
  const begun = (key: string, args: ArrayLike<unknown>): { live: Live; under: Live[] } | null => {
    if (!isRecording()) return null
    const counted = `${state.current}\0${key}`
    const count = state.counts.get(counted) ?? 0
    if (count >= callLimit) return null
    state.counts.set(counted, count + 1)
    const under = (state.frames.getStore() ?? []).filter(({ isSettled }) => !isSettled)
    const enclosing = innermostOf(under)
    const parent = enclosing ? enclosing.call.id : null
    const snapshots = snapshotsOf(args)
    const call: Call = { id: state.calls.length, exportKey: key, test: state.current, parent, depth: under.length, args: snapshots, outcome: 'promised', result: uncloned, stack: '', path: [], isPathCut: false }
    state.calls.push(call)
    state.open += 1
    return { live: { call, isSettled: false, epoch: state.epoch }, under }
  }

  // A call the last file left running counts against no file once its file's capture is cleared.
  const settle = (live: Live, outcome: Call['outcome'], result: unknown, stack: string): void => {
    Object.assign(live.call, { outcome, result, stack })
    live.isSettled = true
    if (live.epoch === state.epoch) state.open -= 1
  }

  const threw = (live: Live, thrown: unknown): void => settle(live, 'threw', thrownOf(thrown, snapshotOf), stackOf(thrown))

  // Runs the call with every side its async context takes stepping its path, a throw passing on as the value it was, which `safe` would wrap into an Error.
  const ranUnder = <R>({ live, under }: { live: Live; under: Live[] }, run: () => R): R => {
    try {
      return state.frames.run([...under, live], run)
    } catch (thrown) {
      threw(live, thrown)
      throw thrown
    }
  }

  // A promise a call returned, read on a side branch, so the caller gets the very promise back with all it carries.
  // The branch's handlers mark the promise handled, so in a baseline a rejection the test leaves unhandled no longer reports as one; no handler-free way to read a settled value exists.
  // The branch runs before any handler the caller attaches later, so the result is snapshotted before the caller can change it.
  const settledLater = (live: Live, promise: Promise<unknown>): void => {
    void promise.then(
      (value) => settle(live, 'returned', snapshotOf(value), ''),
      (thrown: unknown) => threw(live, thrown),
    )
  }

  // Runs one call of an export, keeping it while a baseline records: a declared function's body, which the instrumenter moved into `run` so the declaration stays the very function it was, or a wrapped value's call.
  const __b = <R>(key: string, args: ArrayLike<unknown>, run: () => R): R => {
    const kept = state.isCapturing ? begun(key, args) : null
    if (!kept) return run()
    const result = ranUnder(kept, run)
    if (result instanceof Promise) settledLater(kept.live, result)
    else settle(kept.live, 'returned', snapshotOf(result), '')
    return result
  }

  // Keeps a generator's call by its arguments alone: its body runs as the caller iterates, after the call returns, so no side it takes is its own and its path is cut, which keeps it out of the path checks while a plugin still seeds from it.
  // The generator is called as it is, so its body, its `finally` and its `arguments` stay as they were.
  const __g = <R>(key: string, args: ArrayLike<unknown>, run: () => R): R => {
    const kept = state.isCapturing ? begun(key, args) : null
    if (!kept) return run()
    kept.live.call.isPathCut = true
    const result = ranUnder(kept, run)
    settle(kept.live, 'returned', uncloned, '')
    return result
  }

  // Wraps an exported function as its module loads, as `export const f = __x('a.ts#f', (...) => ...)`, through a proxy, so its name, length, prototype, `this` and `new` stay as they were.
  // Outside a capturing pass, or for a value that is no function, it hands back the value itself.
  const __x = <T>(key: string, value: T): T => {
    if (!state.isCapturing || typeof value !== 'function' || isUnproxied(value)) return value
    // A function whose prototype cannot be read is handed back as it is, rather than failing as its module loads.
    const { data: generator, error } = safe(() => isGenerator(value))
    if (error) return value
    const call = generator ? __g : __b
    return new Proxy(value, {
      apply: (target, thisArg, args) => call(key, args, (): unknown => Reflect.apply(target, thisArg, args)),
      construct: (target, args, newTarget): object => {
        const kept = begun(key, args)
        if (!kept) return Reflect.construct(target, args, newTarget)
        const made: object = ranUnder(kept, () => Reflect.construct(target, args, newTarget))
        settle(kept.live, 'returned', snapshotOf(made), '')
        return made
      },
    })
  }

  return { __t, __n, __l, __r, __s, __w, __h, __c, __d, __o, __i, __v, __q, __f, __u, __m, __e, __x, __b }
}

// The one state every instrumented file and the runner share, which only crush's runner writes.
export const state = stateOf()

// Notes that a test file's justifications were read, by the current test or hook, or by a site's rerun.
export const readMetadata = (path: string): void => {
  if (state.isUnread) return
  if (state.current) state.metadataReaders.add(state.current)
  else state.metadataEntered.add(path)
}

// Runs a read of the tasks' metadata that is no test's, as crush's own and the copies Vitest sends are.
export const unreadBy = <Read>(read: () => Read): Safe<Read> => {
  const { isUnread } = state
  state.isUnread = true
  const output = safe(read)
  state.isUnread = isUnread
  return output
}

const literalJustifications = new WeakSet<object>()
const isEntry = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

// Each entry's fields become getters that note who reads them, so a list saved as its file loads is watched too.
// Getters survive the structured clone Vitest sends task metadata through, where a proxy cannot be cloned.
export const __j = (path: string, entries: readonly unknown[]): readonly unknown[] => {
  literalJustifications.add(entries)
  for (const entry of entries) {
    if (!isEntry(entry)) continue
    for (const [key, value] of Object.entries(entry)) {
      const read = (): unknown => {
        readMetadata(path)
        return value
      }
      Object.defineProperty(entry, key, { get: read, enumerable: true, configurable: true })
    }
  }

  return entries
}

export const isLiteralJustification = (entries: object): boolean => literalJustifications.has(entries)

export const { __t, __n, __l, __r, __s, __w, __h, __c, __d, __o, __i, __v, __q, __f, __u, __m, __e, __x, __b } = countersOf(state)
