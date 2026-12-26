import { z } from 'zod'
import type { CrushInput, PlanFileInput } from '../instrument/instrument.schema.ts'
import { outcomeMutatorName } from '../mutators/mutator.names.ts'
import { type Functions, type JudgedSite, reachingKinds, siteQuestionsOf, testTitleOf } from '../questions/questions.operations.ts'
import { hashOf, unitKeyOf } from '../record/record.operations.ts'
import { type CrushError, failed } from '../utils/errors.ts'
import { entryAt, itemAt } from '../utils/lookup.ts'
import { type Safe, safeAsync } from '../utils/safe.ts'
import type { Candidate, Hold, Judged, RemovableTests, TestName } from './judge.schema.ts'

// One test as judging reads it: its key, what its baseline run cost, and the group its backup must come from outside of.
export type Rider = { key: string; ticks: number; group: string }

export type Status = 'caught' | 'survived' | 'unjudged' | 'unreached'

// One site's verdict from one test file's run.
export type Verdict = { key: string; status: Status; catcher: string | null; backup: string | null }

// The tests that reran against a site, cheapest first by baseline ticks, then by key, so two runs of one project rerun them in one order and name one catcher.
export const ridersOf = (reached: Iterable<string>, tests: ReadonlyMap<string, Rider>): Rider[] => {
  return [...new Set(reached)]
    .flatMap((key) => {
      const rider = tests.get(key)
      return rider ? [rider] : []
    })
    .toSorted((left, right) => left.ticks - right.ticks || left.key.localeCompare(right.key))
}

// Whether a site was reached only by unsteady tests, which never ride, so it is unjudged rather than unreached.
export const isUnsteadyReached = (reached: Iterable<string>, tests: ReadonlyMap<string, Rider>, steady: ReadonlySet<string>): boolean => {
  const reachers = ridersOf(reached, tests)
  return reachers.length > 0 && !reachers.some(({ key }) => steady.has(key))
}

// A test file's task tree as crediting reads it: each suite and test by its id.
type Task = { id: string; type: 'test' } | { id: string; type: 'suite'; tasks: Task[] }

// Every test under each suite of a tree, the file's own top level included, outermost suite first.
export const testsUnderOf = (root: Task): Map<string, string[]> => {
  const under = new Map<string, string[]>()
  const walk = (task: Task): string[] => {
    if (task.type !== 'suite') return [task.id]
    const own: string[] = []
    under.set(task.id, own)
    for (const child of task.tasks) own.push(...walk(child))
    return own
  }

  walk(root)
  return under
}

// What a suite's hooks reached, as `beforeAll` building an app, credited to every test under that suite, since each test runs on that work.
export const creditedOf = (reached: ReadonlyMap<number, ReadonlySet<string>>, testsUnder: ReadonlyMap<string, readonly string[]>): Map<number, Set<string>> => {
  return new Map([...reached].map(([index, ids]) => [index, new Set([...ids].flatMap((id) => testsUnder.get(id) ?? [id]))]))
}

// How Vitest's `sequence.hooks` runs one suite's hooks of a kind: in order with after hooks and cleanups reversed, in order, or all at once.
export type HookSequence = 'stack' | 'list' | 'parallel'

type Hook = () => unknown

type Around = (use: () => Promise<void>) => unknown

// The hooks around one run, bound to their arguments: before groups outermost first, after groups innermost first, one group per suite, and around hooks outermost first.
export type Hooks = { before: Hook[][]; after: Hook[][]; around: Around[] }

// A run of hooks and a body, answering the first error it met, or null when everything passed.
export type Hooked = () => Promise<Error | null>

// `wraps` names what the around hooks run, a test inside `aroundEach` or a suite inside `aroundAll`.
type HookedOfInput = { sequence: HookSequence; wraps: 'test' | 'suite'; hooks: Hooks; body: Hooked }

// A project's own function run as a hooked body, its throw read as its failure, as Vitest reads a test function's.
export const caughtOf = (fn: () => unknown): Hooked => {
  return async (): Promise<Error | null> => (await safeAsync(async () => await fn())).error
}

// Runs every hook in order, one after another, where a throw stops the rest of the kind.
const inOrderOf = async (groups: readonly (readonly Hook[])[], results: unknown[]): Promise<Error | null> => {
  for (const hook of groups.flat()) {
    // oxlint-disable-next-line no-await-in-loop -- each hook may set up what the next reads, and a throw stops the rest
    const { data, error } = await safeAsync(async () => await hook())
    if (error) return error
    results.push(data)
  }

  return null
}

// Runs each group's hooks all at once, group after group, answering a group's errors once it settles.
const inParallelOf = async (groups: readonly (readonly Hook[])[], results: unknown[]): Promise<Error | null> => {
  for (const group of groups) {
    // oxlint-disable-next-line no-await-in-loop -- each group is one suite's, which finishes before the next suite's starts
    const settled = await Promise.all(group.map(async (hook) => await safeAsync(async () => await hook())))
    for (const { data, error } of settled) if (!error) results.push(data)
    const errors = [...new Set(settled.flatMap(({ error }) => (error ? [error] : [])))]
    if (errors.length > 1) return new AggregateError(errors, 'Multiple hooks failed.')
    const [error] = errors
    if (error) return error
  }

  return null
}

// Runs one kind of hooks, group by group, as Vitest's callSuiteHook does: in order, where a throw stops the rest of the kind, or each group all at once, where the group's errors are answered once it settles.
// Adds what each hook returned to `results` in run order as it returns, so a throw keeps what ran before it, as callSuiteHook's cleanups do (vitest run.ts:228).
const kindOf = async (sequence: HookSequence, groups: readonly (readonly Hook[])[], results: unknown[]): Promise<Error | null> => (sequence === 'parallel' ? await inParallelOf(groups, results) : await inOrderOf(groups, results))

// The message Vitest fails a run with when an around hook returns without running what it wraps (vitest run.ts:401).
const unwrappedMessages = {
  test: 'The `runTest()` callback was not called in the `aroundEach` hook. Make sure to call `runTest()` to run the test.',
  suite: 'The `runSuite()` callback was not called in the `aroundAll` hook. Make sure to call `runSuite()` to run the suite.',
}

// A body run as Vitest runs it: inside each around hook, the before groups, then the body, then the after groups, then the cleanups the before hooks returned.
// A throwing before hook skips the body and the rest of its kind but not the after hooks or the cleanups of the hooks before it (vitest run.ts:689-696 and 938-946), and a throwing after hook skips the rest of its kind and the cleanups.
// Under `stack`, each after group and the cleanups run last-registered first, so a rerun leaves nothing, such as fake timers, for the next one, and the first error is the rerun's.
export const hookedOf = ({ sequence, wraps, hooks, body }: HookedOfInput): Hooked => {
  return async (): Promise<Error | null> => {
    const errors: Error[] = []
    const ordered = (group: readonly Hook[]): Hook[] => (sequence === 'stack' ? group.toReversed() : [...group])
    const inner = async (): Promise<void> => {
      const returned: unknown[] = []
      const setUpError = await kindOf(sequence, hooks.before, returned)
      if (setUpError) errors.push(setUpError)
      else {
        const error = await body()
        if (error) errors.push(error)
      }

      const tearDownError = await kindOf(sequence, hooks.after.map(ordered), [])
      if (tearDownError) {
        errors.push(tearDownError)
        return
      }

      const cleanups = returned.flatMap((result) => (typeof result === 'function' ? [(): unknown => Reflect.apply(result, undefined, [])] : []))
      const cleanupError = await kindOf(sequence, [ordered(cleanups)], [])
      if (cleanupError) errors.push(cleanupError)
    }

    const wrappedIn = (use: () => Promise<void>, around: Around): (() => Promise<void>) => {
      return async (): Promise<void> => {
        let isUsed = false
        const used = async (): Promise<void> => {
          isUsed = true
          await use()
        }
        const { error } = await safeAsync(async () => await around(used))
        if (error) errors.push(error)
        else if (!isUsed) errors.push(new Error(unwrappedMessages[wraps]))
      }
    }

    const wrapped = hooks.around.toReversed().reduce(wrappedIn, inner)
    await wrapped()
    const [first] = errors
    return first ?? null
  }
}

type SuitedOfInput = { sequence: HookSequence; suites: Hooks[]; body: Hooked }

// A body inside each suite's `beforeAll`, `afterAll` and `aroundAll`, outermost suite first, each suite closing with its afterAll and its own cleanups before the suite around it.
export const suitedOf = ({ sequence, suites, body }: SuitedOfInput): Hooked => {
  let run = body
  for (const hooks of suites.toReversed()) run = hookedOf({ sequence, wraps: 'suite', hooks, body: run })
  return run
}

// The group a test's backup must come from outside of: its outermost describe, or its file for a test under none, so a backup comes only from another function's tests.
export const groupOf = (file: string, groups: readonly string[]): string => JSON.stringify([file, ...groups.slice(0, 1)])

type Backing = Rider & { answers: string[] }

// A site as an answer names it: its key, and the sites each question a catch answers asks about, by question id.
export type AnsweredSite = { key: string; answerSites: ReadonlyMap<string, ReadonlySet<string>> }

// The sites each question a catch answers asks about, by its id, built over every planned site as the report builds them, so an id names its one site, the occurrence of its code included.
// A question a reach answers is left out, since a test's hits show it.
export const answerSitesOf = (files: PlanFileInput[]): Map<string, ReadonlySet<string>> => {
  const { all } = siteQuestionsOf(judgedSitesOf(files, new Map()))
  return new Map(all.filter(({ kind }) => !reachingKinds.has(kind)).map(({ id, sites }) => [id, new Set(sites)]))
}

// Whether an answer names a question a catch of this very site answers.
const answersSiteOf = (answer: string, { key, answerSites }: AnsweredSite): boolean => Boolean(answerSites.get(answer)?.has(key))

type BackupRidersInput = { riders: readonly Backing[]; catcher: Rider; site: AnsweredSite }

// After a catch, only a test of another group can be the backup, so a site never counts its catcher's neighbours as a second catcher.
// A test answering a question about this site is tried first and one answering another question next, since an answer counts only where its test catches.
export const backupRidersOf = ({ riders, catcher, site }: BackupRidersInput): Backing[] => {
  const others = riders.filter((rider) => rider.group !== catcher.group)
  const rankOf = ({ answers }: Backing): number => {
    if (!answers.length) return 2
    return answers.some((id) => answersSiteOf(id, site)) ? 0 : 1
  }
  return others.toSorted((left, right) => rankOf(left) - rankOf(right))
}

// The other groups' tests answering a question about this site, the only second catchers a judge that finds no redundant tests still looks for, since an answer counts only where its test catches.
export const answeringRidersOf = ({ riders, catcher, site }: BackupRidersInput): Backing[] => riders.filter(({ group, answers }) => group !== catcher.group && answers.some((id) => answersSiteOf(id, site)))

type RidingSide = 'true' | 'false' | 'repeat'

// The sides of a crush's decision a test must have taken for the crush to change what it sees: the side the forced value takes away, and for a loop let through once, a second pass.
// A forced test that did work no longer does it, which a test on the kept side sees too, so such a crush rides both sides.
export const ridingSidesOf = ({ forced, skips }: Pick<CrushInput, 'forced' | 'skips'>): RidingSide[] => {
  if (forced === 'once') return ['repeat']
  const removed = forced ? 'false' : 'true'
  return skips ? [removed, forced ? 'true' : 'false'] : [removed]
}

// The fork side a crush's question asks a test to take: the first it rides, as a dropped operand rides the side opposite the value it is dropped to.
export const askedSideOf = (crush: Pick<CrushInput, 'forced' | 'skips'>): RidingSide => itemAt(ridingSidesOf(crush), 0)

// The plan's named functions by unit key, and the tests whose baseline entered each, which every run kept only for a test that judges sites.
// The fork points are read from the hits of the tests whose baseline and unforced rerun passed, as entries are kept only for those.
export const functionsOf = (files: PlanFileInput[], runs: Pick<Judged, 'entered' | 'hits' | 'tests' | 'rerunFailing'>[]): Functions => {
  const enteredBy = new Map<string, Set<string>>()
  for (const { unit, testKey } of runs.flatMap(({ entered }) => entered)) enteredBy.set(unit, (enteredBy.get(unit) ?? new Set()).add(testKey))
  const counting = new Set(
    runs.flatMap(({ tests, rerunFailing }) => {
      const isRerunFailing = new Set(rerunFailing)
      return tests.filter(({ key, passed }) => passed && !isRerunFailing.has(key)).map(({ key }) => key)
    }),
  )
  const taken = new Set(runs.flatMap(({ hits }) => hits.filter(({ side, testKey }) => (side === 'true' || side === 'false') && counting.has(testKey)).map(({ siteKey }) => siteKey)))
  return { named: new Set(files.flatMap(({ path, units }) => units.flatMap(({ name }) => (name ? [unitKeyOf(path, name)] : [])))), enteredBy, taken }
}

// Every planned site as questions read it, a site no verdict names left unreached.
export const judgedSitesOf = (files: PlanFileInput[], merged: ReadonlyMap<string, Verdict>): JudgedSite[] => {
  return files.flatMap((file) => [
    ...file.switches.map((site) => ({
      key: site.key,
      kind: 'tell' as const,
      mutator: site.mutator,
      file: file.path,
      owner: site.owner,
      code: site.code,
      replacement: site.replacement,
      side: '',
      start: site.start,
      line: site.line,
      status: merged.get(site.key)?.status ?? ('unreached' as const),
      point: '',
      crush: '',
    })),
    ...file.crushes.map((site) => ({
      key: site.key,
      kind: 'crush' as const,
      mutator: '',
      file: file.path,
      owner: site.owner,
      code: site.code,
      replacement: '',
      side: askedSideOf(site),
      start: site.start,
      line: site.line,
      status: merged.get(site.key)?.status ?? ('unreached' as const),
      point: pointKeyOf(file.path, site.decision),
      crush: site.crush,
      forcedEffect: site.forcedEffect,
      edits: site.edits,
    })),
  ])
}

// Only verdicts that read code contribute evidence to a site's justification basis.
export const verdictBasesOf = (runs: { verdicts: { key: string; readHash?: string }[] }[]): Map<string, Set<string>> => {
  const bases = new Map<string, Set<string>>()
  for (const { verdicts } of runs) {
    for (const { key, readHash } of verdicts) {
      if (readHash !== undefined) bases.set(key, (bases.get(key) ?? new Set()).add(readHash))
    }
  }

  return bases
}

// One verdict per site across every test file's run: caught by the first file whose tests caught it, survived when some file's tests reached it and none caught it, and unreached when none reached it.
// A backup comes from the catching file, or else from the next file that also caught it.
export const mergedOf = (runs: Verdict[][]): Map<string, Verdict> => {
  const merged = new Map<string, Verdict>()
  for (const run of runs) {
    for (const verdict of run) {
      const kept = merged.get(verdict.key)
      // A part's verdict carries how this file judged it, such as its basis and reads, which the merged verdict leaves behind.
      if (!kept || rankOf(verdict.status) > rankOf(kept.status)) {
        const { key, status, catcher, backup } = verdict
        merged.set(key, { key, status, catcher, backup })
        continue
      }

      // A verdict reaching here ranks no higher than the kept one, so it names a catcher only when both caught, and a backup is taken only from one that did.
      if (!kept.backup) kept.backup = verdict.catcher
    }
  }

  return merged
}

// The `String` and `Number` calls that gave back their argument as it was in every recorded call, which serve the type checker alone as far as any test shows, so nothing is asked of them.
// Judging weighs such a call against its argument in the baseline, so it survived with no test rerun, where one that changed a value reran the test that saw it.
export const idleConversionsOf = (sites: readonly { key: string; mutator: string; code: string }[], runs: readonly { verdicts: readonly { key: string; status: Status; reruns: number }[] }[]): Set<string> => {
  const unrerun = new Set(runs.flatMap(({ verdicts }) => verdicts.flatMap(({ key, status, reruns }) => (status === 'survived' && reruns === 0 ? [key] : []))))
  return new Set(sites.flatMap(({ key, mutator, code }) => (mutator === 'Coercion' && !code.startsWith('Boolean') && unrerun.has(key) ? [key] : [])))
}

// A catch outranks a survival, which outranks a site no test reached.
const ranks: Record<Status, number> = { unreached: 0, unjudged: 1, survived: 2, caught: 3 }

const rankOf = (status: Status): number => ranks[status]

// A fork point's key in the record: its source's path with its decision's id, since a decision's id names its function and code but not its file.
export const pointKeyOf = (path: string, decision: string): string => JSON.stringify([path, decision])

export const sideKeyOf = (point: string, side: string): string => JSON.stringify([point, side])

// The fork kinds whose false side no removal forces, a loop's body never running or a default never applying, so cov counts only their true side.
const oneSidedKinds: ReadonlySet<string> = new Set(['forOf', 'forIn', 'switchDefault', 'valueDefault'])

// One site as the figures read it: its status, its mutator, and for a crush the fork point it sits on.
export type FigureSite = { key: string; status: Status; mutator: string; point: string }

type FiguresInput = { points: { key: string; kind: string }[]; taken: ReadonlySet<string>; sites: FigureSite[]; justified: ReadonlySet<string> }

// A figure with nothing to measure reads none, so no empty file shows 100%.
const figureOf = (part: number, whole: number, of: string): string => (whole ? `${Math.floor((part * 100) / whole)}%: ${part} of ${whole} ${of}` : 'none')

// cov, the score and behavior cov: a justified site and its fork's sides counted nowhere, outcome mutants apart from the score as behavior cov, and a one-sided fork's true side alone.
export const figuresOf = ({ points, taken, sites, justified }: FiguresInput): string => {
  const counted = sites.filter(({ key }) => !justified.has(key))
  const justifiedPoints = new Set(sites.filter(({ key, point }) => point && justified.has(key)).map(({ point }) => point))
  const sides = points.filter(({ key }) => !justifiedPoints.has(key)).flatMap(({ key, kind }) => (oneSidedKinds.has(kind) ? [sideKeyOf(key, 'true')] : [sideKeyOf(key, 'true'), sideKeyOf(key, 'false')]))
  const scored = counted.filter(({ mutator }) => mutator !== outcomeMutatorName)
  const outcomes = counted.filter(({ mutator }) => mutator === outcomeMutatorName)
  const caughtOf = (list: FigureSite[]): number => list.filter(({ status }) => status === 'caught').length
  const lines = [`cov ${figureOf(sides.filter((side) => taken.has(side)).length, sides.length, 'fork sides')}`, `score ${figureOf(caughtOf(scored), scored.length, 'sites caught')}`]
  if (outcomes.length) lines.push(`behavior cov ${figureOf(caughtOf(outcomes), outcomes.length, 'outcomes checked')}`)
  return lines.join(' · ')
}

// How much source a crush's edits reach over, from its first edit's start to its last edit's end.
export const widthOf = ({ edits }: { edits: { start: number; end: number }[] }): number => Math.max(...edits.map(({ end }) => end)) - Math.min(...edits.map(({ start }) => start))

// The crushes collapse may apply together: each one no test file caught or left unreached, none held back by an earlier run, widest first as collapse applies them.
// Two sides of one decision can never fall together, so a point keeps only its widest crush.
export const candidatesOf = (crushes: Candidate[], statusOf: ReadonlyMap<string, Status>, held: ReadonlySet<string>): Candidate[] => {
  const seen = new Set<number>()
  return crushes
    .filter(({ key }) => statusOf.get(key) === 'survived' && !held.has(key))
    .toSorted((left, right) => widthOf(right) - widthOf(left) || left.start - right.start || left.key.localeCompare(right.key))
    .filter(({ point }) => {
      if (seen.has(point)) return false
      seen.add(point)
      return true
    })
}

// The candidate set a joint check ran, named by its hash, so the report counts only the files that checked the set merge last named.
export const candidatesHashOf = (list: Candidate[]): string => hashOf(JSON.stringify(list))

type HoldBasisInput = { sources: { path: string; hash: string }[]; tests: { file: string; hash: string }[] }

// What every hold rests on: a partner crush may sit in any source and a pillar in any test, so the text of each of them.
export const holdBasisOf = ({ sources, tests }: HoldBasisInput): string => hashOf(JSON.stringify([sources.map(({ path, hash }) => [path, hash]), tests.map(({ file, hash }) => [file, hash])]))

// The holds after a run: each kept while what it rests on is unchanged and its crush still falls alone, and each crush a test file dropped this run held on the basis it has now.
// A crush held again keeps every test that held it, since each is a pillar a removal must keep.
export const heldAfter = (held: readonly Hold[], dropped: Iterable<{ key: string; tests: string[] }>, statusOf: ReadonlyMap<string, Status>, basisOf: (key: string) => string): Hold[] => {
  const kept = new Map(held.filter(({ key, basis }) => statusOf.get(key) === 'survived' && basisOf(key) === basis).map((hold) => [hold.key, { ...hold }]))
  for (const { key, tests } of dropped) {
    const hold = kept.get(key)
    if (hold) hold.tests = [...new Set([...hold.tests, ...tests])]
    else kept.set(key, { key, basis: basisOf(key), tests: [...new Set(tests)] })
  }

  return [...kept.values()].toSorted((left, right) => left.key.localeCompare(right.key))
}

// Whether a removal question could ask to remove a test: never one kept by its own reason, and under `answers` only one written to answer a question.
export const isRemovableOf = ({ answers, keeps }: { answers: string[]; keeps: string | null }, removableTests: RemovableTests): boolean => !keeps && (removableTests === 'all' || answers.length > 0)

export type Shard = { index: number; count: number }

// The test files one shard of the judge command takes: every count-th from its own index, so the shards split the files evenly and none takes a file twice.
export const shareOf = (files: readonly string[], { index, count }: Shard): string[] => files.filter((_, at) => at % count === index)

type StaleInput = { parts: { file: string; hash: string; reads: { path: string; hash: string }[] }[]; testFiles: string[]; hashOf: (path: string) => string | null }

type StaleChange = { path: string; reason: 'changed' | 'missing' | 'unrecorded' }
type StalePart = { file: string; changes: StaleChange[] }

export const stalePartsOf = ({ parts, testFiles, hashOf: currentHashOf }: StaleInput): StalePart[] => {
  const byFile = new Map(parts.map((part) => [part.file, part]))
  const changesFor = (file: string): StalePart[] => {
    const part = byFile.get(file)
    if (!part) return [{ file, changes: [{ path: file, reason: 'unrecorded' }] }]
    const changes = [{ path: file, hash: part.hash }, ...part.reads].flatMap(({ path, hash }): StaleChange[] => {
      const current = currentHashOf(path)
      if (current === hash) return []
      return [{ path, reason: current === null ? 'missing' : 'changed' }]
    })

    return changes.length ? [{ file, changes }] : []
  }

  return testFiles.toSorted().flatMap(changesFor)
}

const nextOccurrenceOf = (base: string, seen: Map<string, number>): number => {
  const count = seen.get(base) ?? 0
  seen.set(base, count + 1)
  return count
}

// The registration ordinal also counts skipped tests, so a rerun can use the same key without having run them.
export const testKeyOf = (file: string, name: TestName, seen: Map<string, number>): string => {
  const fields = [file, name.groups, name.title]
  const occurrence = nextOccurrenceOf(JSON.stringify(fields), seen)
  return JSON.stringify([...fields, occurrence])
}

// A test's key as `testKeyOf` builds it: its file, its groups, its title and its occurrence.
const testKeyInput = z.tuple([z.string(), z.array(z.string()), z.string(), z.number()])

// The test file a test's key names, which every test key begins with.
export const testFileOfKey = (key: string): string => testKeyInput.parse(JSON.parse(key))[0]

const testLabelBaseOf = ({ file, groups, title }: TestName & { file: string }): string => `${file}::${[...groups, title].join(' > ')}`

export const testDisplayNameOf = (file: string, name: TestName, seen: Map<string, number>): TestName => {
  const occurrence = nextOccurrenceOf(testLabelBaseOf({ file, ...name }), seen)
  return occurrence ? { ...name, occurrence } : name
}

export const testLabelOf = ({ file, groups, title, occurrence }: TestName & { file: string }, seen?: Map<string, number>): string => {
  const label = testLabelBaseOf({ file, groups, title })
  return testTitleOf({ groups, title: label, occurrence: seen ? nextOccurrenceOf(label, seen) : occurrence })
}

// Where code ran that no test body ran, for the record's calls: the file loading its modules when `titles` is null, else the hooks of the suite those titles name, the file's own for none.
// Vitest's task ids change between records, so the key is built from what the file names, as a test's is.
type RunKeyInput = { file: string; titles: readonly string[] | null }

export const runKeyOf = ({ file, titles }: RunKeyInput): string => JSON.stringify([file, titles])

// A test as removal reads it: whether it passed, its baseline cost, the question it answers, and any reason given to keep it.
type Tested = { key: string; passed: boolean; ticks: number; answers: string[]; keeps: string | null }

type RemovableInput = {
  tests: Tested[]
  reach: ReadonlyMap<string, ReadonlySet<string>>
  verdicts: ReadonlyMap<string, Verdict>
  holds: readonly Hold[]
  removableTests: RemovableTests
  liveQuestions: ReadonlySet<string>
  catchingTests: ReadonlySet<string>
}

// A test that can go, with how many changes it catches first and which kept tests also catch them.
export type Removable = { key: string; firsts: number; backups: { key: string; count: number }[] }

// The passing tests that hold nothing up, so removing every one together leaves each caught site caught, each reached site reached, and each hold standing.
// A test is kept as a hold's pillar, as a catcher with no backup, as a catcher whose backup is not kept, as the cheapest reacher of a site no kept test reaches, or by its own reason.
export const removableOf = ({ tests, reach, verdicts, holds, removableTests, liveQuestions, catchingTests }: RemovableInput): Removable[] => {
  const passing = new Map(tests.filter(({ passed }) => passed).map((test) => [test.key, test]))
  const isKeptByItself = (test: Tested): boolean => !isRemovableOf(test, removableTests) || (test.answers.some((id) => liveQuestions.has(id)) && catchingTests.has(test.key))
  const kept = new Set([...holds.flatMap((hold) => hold.tests), ...[...passing.values()].filter(isKeptByItself).map(({ key }) => key)])
  // Only a caught site names a catcher, and a failing catcher or backup is never among the tests reaching a site, so neither needs a check of its own.
  const caught = [...verdicts.values()].flatMap(({ catcher, backup }) => (catcher ? [{ catcher, backup }] : []))
  for (const { catcher, backup } of caught) if (!backup) kept.add(catcher)
  // Keeping a catcher only ever covers more sites, so one pass leaves every caught site with a kept catcher or backup.
  for (const { catcher, backup } of caught) if (!(backup && kept.has(backup))) kept.add(catcher)
  for (const reachers of reach.values()) {
    const live = [...reachers].flatMap((key) => passing.get(key) ?? [])
    const isCovered = live.some(({ key }) => kept.has(key))
    const [cheapest] = live.toSorted((left, right) => left.ticks - right.ticks || left.key.localeCompare(right.key))
    if (!isCovered && cheapest) kept.add(cheapest.key)
  }

  // A passing test that reaches no site is offered too, since it holds nothing up.
  return [...passing.keys()]
    .filter((key) => !kept.has(key))
    .toSorted()
    .map((key) => {
      const mine = caught.filter(({ catcher }) => catcher === key)
      const counts = Map.groupBy(mine, ({ backup }) => backup ?? '')
      const backups = [...counts].map(([backup, each]) => ({ key: backup, count: each.length })).toSorted((left, right) => right.count - left.count || left.key.localeCompare(right.key))
      return { key, firsts: mine.length, backups }
    })
}

// Whether every test file dropped the same crushes, each file then having passed its tests with exactly the set collapse applies.
export const dropsAgree = (checks: { dropped: { key: string }[] }[]): boolean => {
  const sets = checks.map(({ dropped }) => {
    return dropped
      .map(({ key }) => key)
      .toSorted()
      .join('\n')
  })
  const [first] = sets
  return sets.every((set) => set === first)
}

type SettledInput = { reach: ReadonlyMap<string, ReadonlySet<string>>; fileOfSite: ReadonlyMap<string, string>; openFiles: ReadonlySet<string> }

// The tests an open question in a source they reach unsettles, which may not be asked to go, so a test reaching no source at all may be.
// A crush that is survived and unheld always asks its own question, so a test that once held it is never asked while it stays that way.
export const unsettledTestsOf = ({ reach, fileOfSite, openFiles }: SettledInput): Set<string> => {
  const unsettled = new Set<string>()
  for (const [site, tests] of reach) {
    if (!openFiles.has(entryAt(fileOfSite, site, `the source of ${site}`))) continue
    for (const test of tests) unsettled.add(test)
  }

  return unsettled
}

// The count and reason a test states in `{ meta: { steps, stepsReason } }`, refused where a value would ask a question no answer could close.
const stepsMetaOf = (meta: object): Safe<{ statedSteps: number | null; stepsReason: string | null }, CrushError> => {
  const steps: unknown = Reflect.get(meta, 'steps')
  const reason: unknown = Reflect.get(meta, 'stepsReason')
  const isCount = typeof steps === 'number' && Number.isInteger(steps) && steps >= 0
  if (steps !== undefined && !isCount) return failed(`meta.steps must be a whole number of 0 or more, not ${JSON.stringify(steps)}`)
  if (reason !== undefined && typeof reason !== 'string') return failed(`meta.stepsReason must be text, not ${JSON.stringify(reason)}`)
  if (reason !== undefined && steps === undefined) return failed('meta.stepsReason needs meta.steps, the count it explains, beside it')
  return { data: { statedSteps: isCount ? steps : null, stepsReason: typeof reason === 'string' ? reason : null }, error: null }
}

// The reason a test is kept, from `{ meta: { keeps } }`, refused where it is not text.
const keepsMetaOf = (meta: object): Safe<string | null, CrushError> => {
  const value: unknown = Reflect.get(meta, 'keeps')
  if (value !== undefined && typeof value !== 'string') return failed(`meta.keeps must be text, not ${JSON.stringify(value)}`)
  return { data: value ?? null, error: null }
}

// The questions a test answers, from `{ meta: { answers } }` as one id or a list of them, refused where it is neither.
const answersMetaOf = (meta: object): Safe<string[], CrushError> => {
  const value: unknown = Reflect.get(meta, 'answers')
  if (value === undefined) return { data: [], error: null }
  if (typeof value === 'string') return { data: [value], error: null }
  const isList = Array.isArray(value) && value.every((id) => typeof id === 'string')
  if (!isList) return failed(`meta.answers must be a question id or a list of them, not ${JSON.stringify(value)}`)
  return { data: value, error: null }
}

// A test's meta as the runner reads it: its stated steps, the question it answers and why it stays, refused at the first value a run cannot read.
export const metaOf = (meta: object): Safe<{ statedSteps: number | null; stepsReason: string | null; answers: string[]; keeps: string | null }, CrushError> => {
  const { data: steps, error: stepsError } = stepsMetaOf(meta)
  if (stepsError) return { data: null, error: stepsError }
  const { data: answers, error: answersError } = answersMetaOf(meta)
  if (answersError) return { data: null, error: answersError }
  const { data: keeps, error: keepsError } = keepsMetaOf(meta)
  if (keepsError) return { data: null, error: keepsError }
  return { data: { ...steps, answers, keeps }, error: null }
}

// Matches the error Vitest fails a test or a hook with when it runs past its timeout.
export const timedOutPattern = /^(?:Test|Hook) timed out in \d+ms/

// A test file or one of its suites as Vitest's runner leaves it: its kind, the errors left on it, and the tasks inside it.
export type SuiteNode = { type: string; name: string; result?: { state?: string; errors?: readonly { message: string }[] }; tasks?: readonly SuiteNode[] }

// Every error a suite or any suite nested in it was left with, as a throwing suite hook leaves one, never a test's own.
const suiteErrorsOf = (node: SuiteNode): { message: string }[] => (node.type === 'test' ? [] : [...(node.result?.errors ?? []), ...(node.tasks ?? []).flatMap(suiteErrorsOf)])

// Why a test file failed outside its tests, from the errors every suite in it was left with, or null when they left none.
// An error with no message still fails the file, so it is named rather than left as empty text a reader would take for none.
export const fileFailureOf = (file: SuiteNode): string | null => {
  const errors = suiteErrorsOf(file)
  if (!errors.length) return null
  return errors.map(({ message }) => message || 'a suite hook threw with no message').join('\n')
}

// Every test in a file or suite that failed, by name.
const failedTestsOf = (node: SuiteNode): string[] => (node.type === 'test' ? (node.result?.state === 'fail' ? [node.name] : []) : (node.tasks ?? []).flatMap(failedTestsOf))

// Why a phase's run of a test file failed: a suite's error, or a test failing there, as one failing only in the verify rerun does, or null when the run passed.
export const runFailureOf = (file: SuiteNode): string | null => {
  const failed = failedTestsOf(file)
  return fileFailureOf(file) ?? (failed.length ? `failed: ${failed.join(', ')}` : null)
}
