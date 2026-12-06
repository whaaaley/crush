import { join } from 'node:path'
import { describe, expect, inject, it } from 'vite-plus/test'
import { exploreExport, type ExploreSlice } from '../explore/edges/explore.ts'
import { getCovered, getSeeds, getUnreplayable, setExploreRun, setFindings } from '../explore/edges/explore.db.ts'
import { explorableOf, graphOf, skippedOf, unexploredOf } from '../explore/targets.operations.ts'
import { shareOf } from '../explore/explore.operations.ts'
import { exploreBudgetOf } from '../explore/limits.operations.ts'
import { getReachEdges, getReachNodes } from '../record/edges/reach.db.ts'
import { openRecord } from '../record/edges/record.db.ts'
import { unitFieldsOf } from '../record/record.operations.ts'
import { exploreLimitsProvideKey, explorePathsProvideKey, exploreSeedProvideKey, recordPathOf, rootProvideKey } from './edges/vitest.ts'
import { testFilePattern } from './edges/plugin.ts'

// Crush's explore of every export the record's baselines called with data it kept, each for a throw from a site no test covered, in what the step's cap leaves after the property pass.
const root = inject(rootProvideKey)
const seed = inject(exploreSeedProvideKey)
const record = openRecord(recordPathOf(root))
const seeds = getSeeds(record)
const covered = getCovered(record)
const limits = inject(exploreLimitsProvideKey)
// The paths a related explore names, or null for a full one, as the plugin provides them.
const paths = inject(explorePathsProvideKey)
const graph = graphOf({ nodes: getReachNodes(record), edges: getReachEdges(record) })
// The runner collects properties before this test. Export search excludes edge-reaching targets and respects related paths.
const candidates = [...seeds.keys()].filter((key) => !testFilePattern.test(unitFieldsOf(key)[0]))
const explorable = new Set(explorableOf({ ...graph, keys: candidates, paths: paths && new Set(paths) }).map(({ key }) => key))
const exports = [...seeds].filter(([key]) => explorable.has(key))

describe('crush:explore', () => {
  it('explores every replayable export', { timeout: 0 }, async ({ annotate, crushExploreProperties }) => {
    const now = (): number => performance.now()
    const budget = exploreBudgetOf(limits, now)
    const targets = [
      ...(crushExploreProperties ?? []),
      ...exports.map(([key, lists]) => {
        let resume: ReturnType<typeof exploreExport> | undefined
        return {
          key,
          search: async (slice: ExploreSlice): Promise<ReturnType<ReturnType<typeof exploreExport>>> => {
            resume ??= exploreExport({ root, key, module: await import(join(root, unitFieldsOf(key)[0])), seeds: lists, covered, seed })
            return resume(slice)
          },
        }
      }),
    ]
    const found = new Set<string>()
    const stopped: { key: string; reason: string }[] = []
    const spent = new Map<string, number>()
    const searched = new Set<string>()
    let active = targets
    while (active.length && budget.isLeft()) {
      const again: typeof targets = []
      for (const [index, target] of active.entries()) {
        if (!budget.isLeft()) break
        const { key } = target
        const started = now()
        const used = budget.used()
        // A finite run shares its remaining time. An unlimited one uses slices so every target gets a turn.
        const leftMs = budget.remainingMs()
        const limitMs = Number.isFinite(leftMs) ? Math.max(1, shareOf({ leftMs, count: active.length - index })) : 2000
        const takeRun = (): boolean => now() - started < limitMs && budget.takeRun()
        // oxlint-disable-next-line no-await-in-loop -- each target shares the same budget and saves its own result before the next one runs
        const explored = await target.search({ limitMs, now, takeRun })
        const ms = Math.round(now() - started)
        const reason = explored instanceof Error ? explored.message : explored.stopped
        setExploreRun(record, { key, ms, at: Temporal.Now.instant().epochMilliseconds, stopped: reason })
        if (explored instanceof Error) throw explored
        if (reason) stopped.push({ key, reason })
        if (explored.isSearched) {
          searched.add(key)
          spent.set(key, (spent.get(key) ?? 0) + ms)
        }
        if (explored.finding) {
          setFindings(record, { plugin: 'explore', targets: [key], findings: [explored.finding] })
          found.add(key)
        } else if (!reason && (explored.isSearched || budget.used() > used || now() - started >= limitMs)) again.push(target)
      }
      active = again
    }

    setFindings(record, { plugin: 'explore', targets: [...searched].filter((key) => !found.has(key)), findings: [] })
    await annotate(`${searched.size} of ${targets.length} targets explored from seed ${seed}, ${budget.used()} runs, ${found.size} findings`, 'explore')
    const isStopped = (key: string): boolean => stopped.some((each) => each.key === key)
    const unsearched = targets.map(({ key }) => key).filter((key) => !searched.has(key) && !isStopped(key))
    const unexplorable = candidates.filter((key) => !explorable.has(key))
    const skipped = { unreplayable: getUnreplayable(record), unexplorable, stopped, unsearched }
    await annotate(['explored:', ...[...spent].map(([key, ms]) => `${key}: ${ms} ms`), 'skipped:', ...skippedOf(skipped)].join('\n'), 'targets')
    if (limits.runs !== 0) expect(searched.size || budget.used(), unexploredOf(skipped)).toBeGreaterThan(0)
  })
})
