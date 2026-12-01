// oxlint-disable typescript/no-unsafe-argument, typescript/no-unsafe-assignment, typescript/no-unsafe-return -- this file handles values the code under test makes, passes or throws, which no static type names
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'oxc-parser'
import { z } from 'zod'
import { encodedOf, snapshotOf, throwLocationOf } from '../../capture/capture.operations.ts'
import { hashOf, unitFieldsOf, unitKeyOf } from '../../record/record.operations.ts'
import { limitedRun, state, type stateOf, stepLimitOf } from '../../judge/counters.ts'
import { type Safe, safe, ThrownValue } from '../../utils/safe.ts'
import { locate } from '../../utils/ast.ts'
import { itemAt } from '../../utils/lookup.ts'
import { drawsOf } from '../utils/draws.ts'
import { seededDraw } from './random.ts'
import { searchOf, type Target, type Verdict } from '../explore.operations.ts'

// The id the counters credit an explored call's sides to, so a run reads its sides off the passes as a test's baseline does.
const exploreId = 'crush:explore'

// A finding as the record keeps it: what failed, where to ask, and the input that showed it.
export type Finding = { key: string; kind: 'throw' | 'property'; target: string; file: string; line: number; function: string; input: string; sourceHash: string }

// A property's two sides and the export holding the relation between them, as a test's meta declares it.
const twinMeta = z.object({ first: z.string(), second: z.string(), related: z.string() })

// What a test's `meta` declares for explore: the export of its own file that maps an input to a verdict, and for a two-run property its twin.
export const exploresMeta = z.object({ explores: z.string(), twin: twinMeta.optional() })

const verdictOutput = z.enum(['passed', 'discarded', 'failed'])

// A property's verdict, a throw from it reading as failed, and an answer that is no verdict as an error the search ends on.
const verdictOf = (result: Safe<unknown, Error>): Verdict | Error => {
  if (result.error) return 'failed'
  const parsed = verdictOutput.safeParse(result.data)
  return parsed.success ? parsed.data : new Error(`an explore property answered ${encodedOf(snapshotOf(result.data))}, which is no verdict`)
}

// Whether a call handed back a thenable, a promise of any realm among them, whose work explore cannot wait on, so both its outcomes are handled here rather than a rejection left unhandled.
// A `then` that cannot be read leaves the answer no thenable, while one that throws as it is attached is a thenable all the same.
const isPromised = (data: unknown): boolean => {
  if ((typeof data !== 'object' && typeof data !== 'function') || data === null) return false
  const { data: then } = safe(() => ('then' in data ? data.then : undefined))
  if (typeof then !== 'function') return false
  safe(() => Reflect.apply(then, data, [(): null => null, (): null => null]))
  return true
}

// What exploring one target left: the finding, if any, whether any call of the target was judged, since only a searched target replaces its findings, and why a stopped search stopped.
export type Explored = { finding: Finding | null; isSearched: boolean; stopped: string | null }
export type ExploreSlice = { limitMs: number; now: () => number; takeRun?: () => boolean }
export type ExploreTarget = { key: string; search: (slice: ExploreSlice) => Explored | Error }

// Runs a call with the counters crediting its sides to explore, copying the passes it made into the counts the search reads, and puts the counters back whether the call returns or throws.
// A throwing input's sides are its run's sides too, so they are counted before the throw is handed on.
// The counters are handed in, so a test runs this on counters of its own rather than the ones crush's runner judges with.
// A counted call's outcome, with how many ticks it took and whether it ran past its tick limit, which stopped it.
type Counted<T> = Safe<T, Error> & { ticks: number; isPastLimit: boolean }

// `limit` is the most ticks the call may take, as a rerun's is, 0 for none, so a call that would run past the cap stops.
export const countedOn = (counters: ReturnType<typeof stateOf>) => {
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
    counters.current = exploreId
    // An explored call is no test's, so capture keeps none of the calls it makes.
    counters.isCapturing = false
    counters.passes.clear()
    counters.isLimitHit = false
    const result = safe(() => limitedRun(counters, limit, call))
    for (const [key, passes] of counters.passes) counts.set(String(key), passes)
    return Object.assign(result, { ticks: counters.ticks - started, isPastLimit: counters.isLimitHit })
  }
}

const counted = countedOn(state)

// The rerun limit of the longest seed, each seed run once with no limit as the tests ran it, so every search call, the first variation included, runs within it; null when a seed answers with a promise.
const seedLimitOf = (seeds: readonly unknown[][], call: (seed: unknown[]) => unknown): ((takeRun?: () => boolean) => number | null | undefined) => {
  let mostTicks = 0
  let next = 0
  return (takeRun) => {
    while (next < seeds.length) {
      if (takeRun && !takeRun()) return undefined
      const each = itemAt(seeds, next++)
      const { data, ticks } = counted(new Map(), () => call(structuredClone(each)), 0)
      if (isPromised(data)) return null
      mostTicks = Math.max(mostTicks, ticks)
    }
    return stepLimitOf(mostTicks)
  }
}

// An export a module holds under a name, or null when it is no function, since only a function can be explored.
const functionOf = (module: unknown, name: string): ((...args: unknown[]) => unknown) | null => {
  const found: unknown = Reflect.get(Object(module), name)
  if (typeof found !== 'function') return null
  return (...args) => Reflect.apply(found, undefined, args)
}

// The line where a runtime export is named, including an export specifier or alias.
export const lineOf = (source: string, name: string, file = 'property.ts'): number => {
  const { module } = parseSync(file, source)
  for (const { entries } of module.staticExports) {
    for (const { exportName, isType } of entries) {
      const exported = exportName.kind === 'Default' ? 'default' : exportName.name
      if (!isType && exported === name && exportName.start !== null) return locate(source)(exportName.start).line
    }
  }
  return 0
}

type PropertyInput = { file: string; source: string; module: unknown; meta: z.infer<typeof exploresMeta>; seeds: unknown[][]; seed: number }

// Explores a property a test file exports and its test declares, from the inputs its own test passed it, failing on a verdict of failed or a throw.
// A property or relation its test names but its file does not export as a function is refused as an error, so a misspelled one never explores in silence.
export const exploreProperty = ({ file, source, module, meta, seeds, seed }: PropertyInput): ExploreTarget['search'] => {
  const property = functionOf(module, meta.explores)
  const related = meta.twin ? functionOf(module, meta.twin.related) : null
  if (!property) return () => new Error(`${file} exports no function ${meta.explores} for explore`)
  if (meta.twin && !related) return () => new Error(`${file} exports no function ${meta.twin?.related} for explore`)
  // A two-run property reads its sides as fields of its input, so its input must be an object; any other property's input is held under one field, so a number or a string reaches it as it was passed.
  if (meta.twin && seeds.some(([input]) => typeof input !== 'object' || input === null)) return () => new Error(`${file} declares ${meta.explores} a two-run property, but its test passed it an input that is no object`)
  const inputOf = (held: object): unknown => (meta.twin ? held : 'input' in held ? held.input : undefined)
  const counts = new Map<string, number>()
  // An answer that is no verdict, or a relation that throws, ends the search with it, as the first such answer refuses the property.
  const refused = { error: null as Error | null }
  const promised = new Error(`${file}'s property ${meta.explores} answered a promise, which explore cannot wait on`)
  // Every call, its relation's too, runs within the rerun limit of the longest seed, so one past it stops the search as an export's does.
  const calibrate = seedLimitOf(seeds, ([input]) => property(input))
  let limit = 0
  let calls = 0
  let stopped: string | null = null
  const judged = (held: object): Verdict => {
    if (refused.error || stopped) return 'stopped'
    calls++
    const answered = counted(counts, () => property(inputOf(held)), limit)
    if (answered.isPastLimit) {
      stopped = 'a call ran past its limit'
      return 'stopped'
    }

    if (isPromised(answered.data)) {
      refused.error ??= promised
      return 'stopped'
    }

    const verdict = verdictOf(answered)
    if (!(verdict instanceof Error)) return verdict
    refused.error = verdict
    return 'stopped'
  }
  const target: Target = { seeds: seeds.map(([input]) => (meta.twin ? Object(input) : { input })), property: judged, counts }
  if (meta.twin && related) {
    const relation = meta.twin.related
    const relatedOf = (input: object): boolean => {
      if (refused.error || stopped) return false
      const { data, error, isPastLimit } = counted(new Map(), () => related(input), limit)
      if (isPastLimit) stopped = 'a call ran past its limit'
      else if (error) refused.error ??= new Error(`${file}'s relation ${relation} threw: ${error.message}`)
      else if (isPromised(data)) refused.error ??= new Error(`${file}'s relation ${relation} answered a promise, which explore cannot wait on`)
      return !refused.error && !stopped && Boolean(data)
    }
    target.twin = { first: meta.twin.first, second: meta.twin.second, related: relatedOf }
  }

  let resume: ReturnType<typeof searchOf> | undefined
  return (slice) => {
    if (slice.limitMs <= 0) return { finding: null, isSearched: false, stopped: null }
    const calibrated = calibrate(slice.takeRun)
    if (calibrated === undefined) return { finding: null, isSearched: false, stopped: null }
    if (calibrated === null) return promised
    limit = calibrated
    resume ??= searchOf({ target, random: drawsOf(seededDraw(seed)) })
    const was = calls
    const found = resume(slice)
    if (refused.error) return refused.error
    if (stopped) return { finding: null, isSearched: false, stopped }
    if (!found) return { finding: null, isSearched: calls > was, stopped: null }
    const key = unitKeyOf(file, meta.explores)
    const finding: Finding = { key, kind: 'property', target: key, file, line: lineOf(source, meta.explores, file), function: meta.explores, input: encodedOf(snapshotOf(inputOf(found.input))), sourceHash: hashOf(source) }
    return { finding, isSearched: true, stopped: null }
  }
}

type ExportInput = { root: string; key: string; module: unknown; seeds: unknown[][]; covered: ReadonlySet<string>; seed: number }

// Explores an export for a throw from a site no test covered, varying the argument lists the tests passed it; a covered throw is a refusal the tests already expect.
export const exploreExport = ({ root, key, module, seeds, covered, seed }: ExportInput): ((slice: ExploreSlice) => Explored) => {
  const [, name] = unitFieldsOf(key)
  const fn = functionOf(module, name)
  // An export the capture saw called is a function, unless its module changed since, which leaves nothing to explore.
  if (!fn) return () => ({ finding: null, isSearched: false, stopped: null })
  const counts = new Map<string, number>()
  // The uncovered site the failing call threw from, which names the finding, with the file and line it is asked at.
  const failed = { site: '', file: '', line: 0 }
  // A thrown value that is no Error carries no stack of its own, so it names no site and is no finding.
  const siteOf = (error: Error): { site: string; file: string; line: number } | null => {
    if (error instanceof ThrownValue) return null
    const location = throwLocationOf({ stack: error.stack ?? '', root })
    return location && { ...location, site: `${location.file}:${location.line}` }
  }
  // Only a call that answered synchronously within its limit was judged, so an export that answers with a promise, or runs past its limit, is stopped and named with why.
  const promised = 'it answers with a promise, which explore cannot wait on'
  const calibrate = seedLimitOf(seeds, (args) => fn(...args))
  let limit = 0
  let calls = 0
  let stopped: string | null = null
  const judged = (input: object): Verdict => {
    const args = Object.values(input)
    const { data, error, isPastLimit } = counted(counts, () => fn(...args), limit)
    // An export that answers with a promise does its work where explore cannot wait, so its first promise stops the search.
    if (isPromised(data)) stopped = promised
    else if (isPastLimit) stopped = 'a call ran past its limit'
    if (stopped) return 'stopped'
    calls++
    const thrown = error ? siteOf(error) : null
    if (!thrown || covered.has(thrown.site)) return 'passed'
    Object.assign(failed, thrown)
    return 'failed'
  }
  const target: Target = { seeds: seeds.map((args) => Object.fromEntries(args.entries())), property: judged, counts }
  let resume: ReturnType<typeof searchOf> | undefined
  return (slice) => {
    if (slice.limitMs <= 0) return { finding: null, isSearched: false, stopped: null }
    const calibrated = calibrate(slice.takeRun)
    if (calibrated === undefined) return { finding: null, isSearched: false, stopped: null }
    if (calibrated === null) return { finding: null, isSearched: false, stopped: promised }
    limit = calibrated
    resume ??= searchOf({ target, random: drawsOf(seededDraw(seed)) })
    const was = calls
    const found = resume(slice)
    if (!found) return { finding: null, isSearched: calls > was && !stopped, stopped }
    const atSource = readFileSync(join(root, failed.file), 'utf8')
    const finding: Finding = { key: failed.site, kind: 'throw', target: key, file: failed.file, line: failed.line, function: name, input: encodedOf(snapshotOf(Object.values(found.input))), sourceHash: hashOf(atSource) }
    return { finding, isSearched: true, stopped: null }
  }
}
