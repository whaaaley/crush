import { editsOf } from './utils/edits.ts'
import { readPathsOf, sizeLimitOf, twinReadsOf } from './utils/guide.ts'
import { keptInputsOf } from './utils/keep.ts'
import { poolsOf } from './utils/pools.ts'
import { twinOf } from './utils/twin.ts'
import type { Random } from './utils/draws.ts'
import { fieldOf, holderKeyOf, withAt } from './utils/reads.ts'
import { itemAt } from '../utils/lookup.ts'

// `stopped` ends the search with nothing found, as a target answers once it can no longer be explored.
export type Verdict = 'passed' | 'discarded' | 'failed' | 'stopped'

// What a target supplies, and all the search knows of it; the inputs are plain data of objects, arrays, numbers and strings.
export type Target = {
  // Inputs that reach the property, at least one.
  seeds: object[]
  property: (input: object) => Verdict
  // The fork counters a run of the property fills.
  counts: Map<string, number>
  // For a property over two runs: the keys of the input's two sides, and the relation its precondition holds between them.
  twin?: { first: string; second: string; related: (input: object) => boolean }
}

export type Found = { input: object } | undefined

// The settings crush+fable's were frozen at, from generic.ts.
// `most` is the most second sides one edited input gets, `tries` how often an edit the property discards is drawn again.
const settings = { most: 12, tries: 16 }

type SearchBudget = { limitMs: number; now: () => number; takeRun?: () => boolean }
type SearchInput = { target: Target; random: Random } & SearchBudget

// A port of generic.ts, crush+fable with nothing of one target in it: every name, value and shape it uses is read off the seeds and the inputs it keeps.
export const searchOf = ({ target, random: r }: Pick<SearchInput, 'target' | 'random'>): ((budget: SearchBudget) => Found) => {
  const { counts } = target
  // A target with no seed has nothing to vary, so the search finds nothing.
  if (!target.seeds.length) return () => undefined

  // Every call of the target counts against the budget, its relation's and the seeds' first runs included, so the clock starts before any and is read before each; a spent budget or a stopped target calls neither again.
  let isSpent = false
  let isDone = false
  let take = (): boolean => false
  // An input a run on the plain input failed on, whichever step ran it, a seed's path, an edit's discard check or its test, so no failure seen is lost; once one is seen the target runs no more, and the search returns it.
  let failedOn: object | null = null
  // Guidance runs the target on a proxy that tracks its reads, which the target may refuse where it accepts the plain input, as `structuredClone` does, so only a plain run's failure is kept as a finding.
  // Run on a copy so writes cannot change the corpus or the input saved with a finding.
  const runOn = (input: object, isPlain: boolean): Verdict => {
    if (isDone || failedOn || !take()) return 'stopped'
    const verdict = target.property(isPlain ? structuredClone(input) : input)
    if (verdict === 'stopped') isDone = true
    if (isPlain && verdict === 'failed') failedOn = input
    return verdict
  }
  const property = (input: object): Verdict => runOn(input, true)
  const guided = (input: object): Verdict => runOn(input, false)
  const ownTwin = target.twin
  const twin = ownTwin && { ...ownTwin, related: (input: object): boolean => !isDone && !failedOn && take() && ownTwin.related(input) }

  // An input without its second side, which is what gets kept and edited, and the same with its first side standing on both.
  const baseOf = (input: object): object => (twin ? withAt(input, [twin.second], 0, () => null) : input)
  const mirrored = (base: object): object => (twin ? withAt(base, [twin.second], 0, (holder) => fieldOf(holder, twin.first)) : base)
  const forRead = (base: object): object => structuredClone(mirrored(base))

  const pools = poolsOf(r)
  const { learnInput } = pools

  const seedBases = target.seeds.map(baseOf)
  const kept = keptInputsOf(r, learnInput, sizeLimitOf(seedBases))
  const { queue, groupList, join } = kept
  const check = (base: object): Verdict => {
    counts.clear()
    return property(mirrored(base))
  }

  // The seeds are learned twice, since which fields are tags is known only once every seed has been seen.
  for (const base of seedBases) learnInput(base)
  pools.forget()
  // Only the seeds teach lengths, since a kept input repeats its seed's arrays and would make every list look fixed.
  for (const base of seedBases) {
    learnInput(base)
    pools.learnLengths(base)
  }
  let nextSeed = 0

  const pathsOf = readPathsOf({ property: guided, mirrored: forRead, twin })
  // A two-run input's sides and what its relation read of them, together, so one check stands for both.
  const twinned = twin ? { twin, readsOf: twinReadsOf({ twin, mirrored: forRead }) } : null
  const { edit, resized } = editsOf({ r, pools, readPathsOf: pathsOf, kept: () => queue })

  const { planOf, vary } = twinOf({ r, pools, resized })

  const canContinue = (): boolean => !isSpent && !isDone && !failedOn
  return ({ limitMs, now, takeRun }) => {
    const start = now()
    isSpent = false
    take = (): boolean => {
      if (isSpent || now() - start >= limitMs || (takeRun && !takeRun())) isSpent = true
      return !isSpent
    }
    while (nextSeed < seedBases.length && canContinue()) {
      const base = itemAt(seedBases, nextSeed)
      check(base)
      if (isSpent) break
      nextSeed++
      join(base, kept.pathOf(counts.keys()), true)
      queue.push(base)
    }

    // A failure ends the search at once, before any more guidance or relation calls, so nothing run after it can replace it.
    while (canContinue()) {
      const parent = r.pick(r.pick(groupList))
      // A discarded edit is redrawn up to the retry limit. The last check also supplies the base's path and verdict.
      let base = edit(parent)
      let verdict = check(base)
      for (let tries = 0; tries < settings.tries && verdict === 'discarded'; tries++) {
        base = edit(parent)
        verdict = check(base)
      }
      if (!canContinue()) break
      const path = kept.pathOf(counts.keys())
      const plan = twinned && planOf(fieldOf(base, twinned.twin.first), twinned.readsOf(base), holderKeyOf([twinned.twin.first]), [twinned.twin.first])
      if (!twinned || !plan) {
        kept.keep(base, path, counts)
        continue
      }

      const { first, second } = twinned.twin
      const variants = Math.min(settings.most, 1 + plan.free)
      for (let index = 0; index < variants && canContinue(); index++) {
        const input = withAt(base, [second], 0, (holder) => vary(fieldOf(holder, first), plan, holderKeyOf([first]), holder))
        counts.clear()
        property(input)
        if (canContinue()) kept.keep(base, path, counts)
      }
    }

    return failedOn ? { input: failedOn } : undefined
  }
}

// One target's share of what is left, split evenly over the `count` targets still to search, so a target stopped at once leaves its time to the rest.
export const shareOf = ({ leftMs, count }: { leftMs: number; count: number }): number => Math.floor(leftMs / count)
